package web

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/comoland/como/js"
	iohandle "github.com/comoland/como/lib/internal"
)

const defaultFetchTimeout = 30 * time.Second

// FetchRequestOptions represents the options for a fetch request
type FetchRequestOptions struct {
	Method         string            `json:"method"`
	Headers        map[string]string `json:"headers"`
	Body           interface{}       `json:"body"`
	Mode           string            `json:"mode"`
	Credentials    string            `json:"credentials"`
	Cache          string            `json:"cache"`
	Redirect       string            `json:"redirect"`
	Referrer       string            `json:"referrer"`
	ReferrerPolicy string            `json:"referrerPolicy"`
	Integrity      string            `json:"integrity"`
	Keepalive      bool              `json:"keepalive"`
	Timeout        int               `json:"timeout"`
}

type fetchRuntime struct {
	mu      sync.Mutex
	jar     http.CookieJar
	cancels map[string]context.CancelFunc
}

var fetchRuntimes sync.Map

func fetchRuntimeFor(ctx *js.Context) *fetchRuntime {
	if state, ok := fetchRuntimes.Load(ctx); ok {
		return state.(*fetchRuntime)
	}

	jar, err := cookiejar.New(nil)
	if err != nil {
		jar = nil
	}

	state := &fetchRuntime{
		jar:     jar,
		cancels: make(map[string]context.CancelFunc),
	}

	actual, loaded := fetchRuntimes.LoadOrStore(ctx, state)
	if !loaded {
		ctx.OnExit(func() {
			fetchRuntimes.Delete(ctx)

			state.mu.Lock()
			cancels := state.cancels
			state.cancels = make(map[string]context.CancelFunc)
			state.mu.Unlock()

			for _, cancel := range cancels {
				cancel()
			}
		})
	}

	return actual.(*fetchRuntime)
}

func (s *fetchRuntime) register(id string, cancel context.CancelFunc) {
	s.mu.Lock()
	s.cancels[id] = cancel
	s.mu.Unlock()
}

func (s *fetchRuntime) cancel(id string) {
	s.mu.Lock()
	cancel, ok := s.cancels[id]
	if ok {
		delete(s.cancels, id)
	}
	s.mu.Unlock()

	if ok {
		cancel()
	}
}

type fetchBody struct {
	io.ReadCloser
	once    sync.Once
	onClose func()
}

func (b *fetchBody) Close() error {
	err := b.ReadCloser.Close()
	b.once.Do(b.onClose)
	return err
}

func fetchBodyReader(body interface{}) io.Reader {
	switch value := body.(type) {
	case string:
		return strings.NewReader(value)
	case []byte:
		return bytes.NewReader(value)
	case map[string]interface{}:
		if buffer, ok := value["buffer"]; ok {
			if data, ok := buffer.([]byte); ok {
				return bytes.NewReader(data)
			}
		}
	}

	return nil
}

func registerFetch(ctx *js.Context) {
	state := fetchRuntimeFor(ctx)
	mod := ctx.NewModule("fetch.go")

	mod.Export("op_fetch_start", func(args js.Arguments) interface{} {
		if args.Len() == 0 {
			return ctx.Throw("op_fetch_start requires a url")
		}

		rawURL, ok := args.Get(0).(string)
		if !ok {
			return ctx.Throw("fetch arg(0) must be a string")
		}

		parsedURL, err := url.Parse(rawURL)
		if err != nil || parsedURL.Scheme == "" || parsedURL.Host == "" {
			return ctx.Throw(fmt.Sprintf("url '%s' is not valid", rawURL))
		}

		options := FetchRequestOptions{
			Method:         "GET",
			Mode:           "cors",
			Credentials:    "same-origin",
			Cache:          "default",
			Redirect:       "follow",
			Referrer:       "about:client",
			ReferrerPolicy: "no-referrer-when-downgrade",
			Keepalive:      false,
		}

		if args.Len() > 1 {
			if mapErr := args.GetMap(1, &options); mapErr != nil {
				return ctx.Throw(mapErr.Error())
			}
		}

		body := fetchBodyReader(options.Body)
		if body == nil {
			body = strings.NewReader("")
		}

		requestContext, cancel := context.WithCancel(context.Background())
		req, err := http.NewRequestWithContext(requestContext, options.Method, parsedURL.String(), body)
		if err != nil {
			cancel()
			return ctx.Throw(err.Error())
		}

		for key, value := range options.Headers {
			req.Header.Set(http.CanonicalHeaderKey(key), value)
		}

		if req.Header.Get("Accept") == "" {
			req.Header.Set("Accept", "*/*")
		}

		if req.Header.Get("Connection") == "" {
			req.Header.Set("Connection", "close")
		}

		// A `Connection: close` header on its own only tells the server. net/http still
		// puts the connection back in the shared idle pool, and the next request goes
		// out on a socket the server has already closed — which some servers answer
		// with a bare 400. Setting Request.Close makes the transport agree with the
		// header it is sending.
		req.Close = strings.EqualFold(req.Header.Get("Connection"), "close")

		if options.Referrer != "" && options.Referrer != "about:client" {
			req.Header.Set("Referer", options.Referrer)
		}

		var jar http.CookieJar
		if options.Credentials != "omit" {
			jar = state.jar
		}

		timeout := defaultFetchTimeout
		if options.Timeout > 0 {
			timeout = time.Duration(options.Timeout) * time.Millisecond
		}

		id := generateUUID()
		state.register(id, cancel)

		promise := ctx.Async(func(async js.Promise) {
			redirected := false
			client := &http.Client{
				Transport: http.DefaultTransport,
				Timeout:   timeout,
				Jar:       jar,
				CheckRedirect: func(req *http.Request, via []*http.Request) error {
					switch options.Redirect {
					case "error":
						return errors.New("TypeError: redirect mode is error")
					case "manual":
						return http.ErrUseLastResponse
					case "follow":
						if len(via) >= 10 {
							return errors.New("stopped after 10 redirects")
						}
						redirected = true
						return nil
					default:
						return errors.New("invalid redirect option")
					}
				},
			}

			res, err := client.Do(req)
			if err != nil {
				state.cancel(id)
				async.Reject(err.Error())
				return
			}

			bodyHandle := ""
			if res.Body != nil {
				body := &fetchBody{
					ReadCloser: res.Body,
					onClose: func() {
						state.cancel(id)
					},
				}
				bodyHandle = iohandle.NewHandle(body, nil, body)
			} else {
				state.cancel(id)
			}

			headers := make(map[string]interface{})
			for key, value := range res.Header {
				if strings.EqualFold(key, "Set-Cookie") {
					headers["set-cookie"] = value
					continue
				}
				headers[strings.ToLower(key)] = strings.Join(value, ",")
			}

			async.Resolve(map[string]interface{}{
				"headers":    headers,
				"statusText": http.StatusText(res.StatusCode),
				"status":     res.StatusCode,
				"type":       "basic",
				"url":        res.Request.URL.String(),
				"redirected": redirected,
				"bodyHandle": bodyHandle,
			})
		})

		return map[string]interface{}{
			"id":      id,
			"promise": promise,
		}
	})

	mod.Export("op_fetch_cancel", func(args js.Arguments) interface{} {
		if args.Len() == 0 {
			return ctx.Throw("op_fetch_cancel requires a request id")
		}

		id, ok := args.Get(0).(string)
		if !ok {
			return ctx.Throw("request id must be a string")
		}

		state.cancel(id)
		return nil
	})
}
