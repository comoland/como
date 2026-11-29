package std

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"

	"github.com/comoland/como/js"
)

type server2Options struct {
	Address        string   `mapstructure:"address"`
	StaticDir      string   `mapstructure:"staticDir"`
	StaticPrefix   string   `mapstructure:"staticPrefix"`
	MaxBodySize    int64    `mapstructure:"maxBodySize"`
	TrustedProxies []string `mapstructure:"trustedProxies"`
}

type nopFlusher struct{}

func (nopFlusher) Flush() {}

func initHTTP(ctx *js.Context) {
	p := ctx.NewModule("std::server2.go")
	p.Export("http", func(args js.Arguments) any {
		opts, err := parseServer2Options(args)
		if err != nil {
			return ctx.Throw(err.Error())
		}

		trusted, err := parseTrustedProxies(opts.TrustedProxies)
		if err != nil {
			return ctx.Throw(err.Error())
		}

		ctx.Ref()
		fn := args.GetValue(1).Dup()
		baseCtx, cancel := context.WithCancel(context.Background())
		maxBody := opts.MaxBodySize

		mux := http.NewServeMux()
		if dir := strings.TrimSpace(opts.StaticDir); dir != "" {
			prefix := opts.StaticPrefix
			if strings.TrimSpace(prefix) == "" {
				prefix = defaultStaticPrefix
			}
			if !strings.HasPrefix(prefix, "/") {
				prefix = "/" + prefix
			}
			if !strings.HasSuffix(prefix, "/") {
				prefix += "/"
			}
			mux.Handle(prefix, http.StripPrefix(prefix, http.FileServer(boundedDir(dir))))
		}

		mux.HandleFunc("/", func(w http.ResponseWriter, req *http.Request) {
			flusher, ok := w.(http.Flusher)
			if !ok {
				flusher = nopFlusher{}
			}

			resEnded := false
			isBodyRead := false
			message := make(chan []byte, 1)

			sendMessage := func(payload []byte) {
				select {
				case message <- payload:
				case <-req.Context().Done():
				}
			}

			readBody := func() ([]byte, error) {
				if isBodyRead {
					return nil, errors.New("request body already consumed")
				}

				isBodyRead = true
				defer req.Body.Close()
				if maxBody < 0 {
					return io.ReadAll(req.Body)
				}

				data, readErr := io.ReadAll(io.LimitReader(req.Body, maxBody+1))
				if readErr != nil {
					return nil, readErr
				}
				if int64(len(data)) > maxBody {
					return nil, errBodyTooLarge
				}
				return data, nil
			}

			request := map[string]any{
				// "id":       int64(req.ID()),
				"ip":     clientIP(req, trusted),
				"method": req.Method,
				"uri":    req.RequestURI,
				"path":   req.URL.Path,
				"host":   req.Host,
				"query": func(args js.Arguments) interface{} {
					key, ok := args.Get(0).(string)
					queries := req.URL.Query()
					if !ok {
						// Return all queries, converting to string for single values, array for multiple
						result := map[string]interface{}{}
						for k, values := range queries {
							if len(values) == 1 {
								result[k] = values[0]
							} else {
								result[k] = values
							}
						}
						return result
					}

					// Return single string if one value, array if multiple
					values := queries[key]
					if len(values) == 0 {
						return nil
					}
					if len(values) == 1 {
						return values[0]
					}
					return values
				},
				"header": func(args js.Arguments) interface{} {
					key, ok := args.Get(0).(string)
					if !ok {
						return ctx.Throw("header arg(0) must be a string")
					}

					c := req.Header.Get(key)
					return c
				},
				"headers": func(args js.Arguments) interface{} {
					headers := map[string]interface{}{}
					for name, values := range req.Header {
						for _, value := range values {
							headers[name] = value
						}
					}

					return headers
				},
				"cookie": func(args js.Arguments) interface{} {
					key, ok := args.Get(0).(string)
					if !ok {
						return ctx.Throw("cookie arg(0) must be a string")
					}

					c, err := req.Cookie(key)

					if err != nil {
						// ctx.Throw2("unknown")
						return nil
					}

					return c.Value
				},
				"cookies": func(args js.Arguments) interface{} {
					cookies := req.Cookies()
					raw, err := json.Marshal(&cookies)
					if err != nil {
						return ctx.Throw(err.Error())
					}

					return ctx.ParseJSON(string(raw))
				},
				"body": func(args js.Arguments) interface{} {
					b, err := readBody()
					if err != nil {
						return ctx.Throw(err.Error())
					}

					return string(b)
				},
				"buffer": func(args js.Arguments) interface{} {
					b, err := readBody()
					if err != nil {
						return ctx.Throw(err.Error())
					}

					return b
				},
				"form": func(args js.Arguments) interface{} {
					maxMemory, ok := args.GetNumber(0)
					if !ok {
						maxMemory = 10 << 20
					}

					return ctx.Async(func(async js.Promise) {
						err := req.ParseMultipartForm(int64(maxMemory))
						if err != nil {
							async.Reject(err.Error())
							return
						}

						async.Resolve(map[string]interface{}{
							"headers": func(args js.Arguments) interface{} {
								for _, fheaders := range req.MultipartForm.File {
									for _, hdr := range fheaders {
										fmt.Println("files size ==> ", hdr.Size)
										fmt.Println("files mime ==> ", hdr.Header.Get("Content-Type"))
										file, _ := hdr.Open()
										defer file.Close()
									}
								}

								for _, fheaders := range req.MultipartForm.Value {
									for _, hdr := range fheaders {
										fmt.Println("values ===> ", hdr)
									}
								}

								return nil
							},
							"fromFile": func(args js.Arguments) interface{} {
								file, ok := args.Get(0).(string)
								if !ok {
									return ctx.Throw("file arg(0) must be a string")
								}

								return ctx.Async(func(async js.Promise) {
									file, handler, err := req.FormFile(file)
									if err != nil {
										async.Reject(err.Error())
										return
									}

									defer file.Close()

									ret, err := io.ReadAll(file)
									if err != nil {
										async.Reject(err.Error())
										return
									}

									async.Resolve(map[string]interface{}{
										"size": handler.Size,
										"mime": handler.Header.Get("Content-Type"),
										"name": handler.Filename,
										"data": ret,
									})
								})
							},
							"fromValue": func(args js.Arguments) interface{} {
								val, ok := args.Get(0).(string)
								if !ok {
									return ctx.Throw("arg(0) must be a string - name of form value")
								}

								return ctx.Async(func(async js.Promise) {
									value := req.FormValue(val)
									async.Resolve([]byte(value))
								})
							},
						})
					})
				},
				"file": func(args js.Arguments) interface{} {
					file, ok := args.Get(0).(string)
					if !ok {
						return ctx.Throw("file arg(0) must be a string")
					}

					promise := ctx.NewPromise()

					go func() {
						err := req.ParseMultipartForm(10 << 20)
						if err != nil {
							promise.Reject(err.Error())
							return
						}

						file, handler, err := req.FormFile(file)
						if err != nil {
							promise.Reject(err.Error())
							return
						}

						defer file.Close()

						ret, err := io.ReadAll(file)
						if err != nil {
							promise.Reject(err.Error())
							return
						}

						promise.Resolve(map[string]interface{}{
							"size": handler.Size,
							"mime": handler.Header.Get("Content-Type"),
							"name": handler.Filename,
							"data": ret,
						})
					}()

					return promise

				},
				"on": func(args js.Arguments) interface{} {
					event, ok := args.Get(0).(string)
					if !ok {
						return ctx.Throw("event key must be a string")
					}

					promise := ctx.NewPromise()
					switch event {
					case "data":
						hasBody := req.ContentLength != 0
						go func() {
							promise.Resolve(hasBody)
						}()
					case "disconnect":
						go func() {
							<-req.Context().Done()
							promise.Resolve(true)
						}()
					default:
						return ctx.Error("unknown event name")
					}

					return promise
				},
			}

			response := map[string]interface{}{
				"redirect": func(args js.Arguments) interface{} {
					if resEnded {
						return nil
					}

					url := args.GetString(0)

					code, ok := args.GetNumber(1)
					if !ok {
						code = 303
					}

					resEnded = true
					http.Redirect(w, req, url, int(code))
					sendMessage(nil)
					return nil
				},
				"status": func(args js.Arguments) interface{} {
					key, ok := args.Get(0).(int64)
					if !ok {
						return ctx.Throw("res status must be a number: ex re.status(301)")
					}

					w.WriteHeader(int(key))
					return nil
				},
				"header": func(args js.Arguments) interface{} {
					key, ok := args.Get(0).(string)
					if !ok {
						return ctx.Throw("header key must be a string")
					}

					value, ok := args.Get(1).(string)
					if !ok {
						return ctx.Throw("header value must be a string")
					}

					w.Header().Add(key, value)
					return nil
				},
				"cookie": func(args js.Arguments) interface{} {
					key, ok := args.Get(0).(string)
					if !ok {
						return ctx.Throw("header key must be a string")
					}

					value, ok := args.Get(1).(string)
					if !ok {
						return ctx.Throw("header value must be a string")
					}

					cookie := http.Cookie{
						Path:     "/",
						Name:     key,
						Value:    value,
						SameSite: http.SameSiteLaxMode,
					}

					if args.Len() > 2 && args.Get(2) != nil {
						if err := args.GetMap(2, &cookie, js.FieldHooks{
							"SameSite": func(v interface{}) (interface{}, error) {
								s, ok := v.(string)
								if !ok {
									return v, nil // let mapstructure handle number etc.
								}

								switch strings.ToLower(strings.TrimSpace(s)) {
								case "strict":
									return http.SameSiteStrictMode, nil
								case "none":
									return http.SameSiteNoneMode, nil
								case "default":
									return http.SameSiteDefaultMode, nil
								case "lax", "":
									return http.SameSiteLaxMode, nil
								default:
									return http.SameSiteLaxMode, nil
								}
							},
						}); err != nil {
							return ctx.Throw(err.Error())
						}
					}

					http.SetCookie(w, &cookie)
					return nil
				},
				"clearCookie": func(args js.Arguments) interface{} {
					key, ok := args.Get(0).(string)
					if !ok {
						return ctx.Throw("clearCookie arg(0) must be a string")
					}

					http.SetCookie(w, &http.Cookie{
						Path:   "/",
						Name:   key,
						MaxAge: 0,
					})
					return nil
				},
				"flush": func(args js.Arguments) interface{} {
					defer flusher.Flush()
					return nil
				},
				"write": func(args js.Arguments) interface{} {
					if resEnded {
						return nil
					}

					switch val := args.Get(0).(type) {
					case []byte:
						w.Write(val)
					case string:
						w.Write([]byte(val))
					default:
						return ctx.Throw("TypeError: stream accepts buffer or string only")
					}

					defer flusher.Flush()
					return nil
				},
				"body": func(args js.Arguments) interface{} {
					if resEnded {
						return nil
					}

					var b = []byte(nil)
					switch val := args.Get(0).(type) {
					case []byte:
						b = append(b, val...)
					case string:
						b = []byte(val)
					default:
						return ctx.Throw("Response Body type unknown")
					}

					resEnded = true
					sendMessage(b)
					return nil
				},
				"body2": func(args js.Arguments) any {
					if resEnded {
						return nil
					}

					switch val := args.Get(0).(type) {
					case []byte:
						if _, err := w.Write(val); err != nil {
							return ctx.Throw(err.Error())
						}
					case string:
						if _, err := w.Write([]byte(val)); err != nil {
							return ctx.Throw(err.Error())
						}
					default:
						return ctx.Throw("Response Body type unknown")
					}

					flusher.Flush()
					promise := ctx.NewPromise()
					go func() {
						promise.Resolve(nil)
					}()
					return promise
				},
				"end": func(args js.Arguments) any {
					if resEnded {
						return nil
					}
					resEnded = true
					sendMessage(nil)
					return nil
				},
			}

			ctx.Channel <- func() {
				m := map[string]any{
					"req": request,
					"res": response,
				}

				fn.Call(m)
			}

			var payload []byte
			select {
			case payload = <-message:
			case <-req.Context().Done():
				return
			}
			if len(payload) > 0 {
				_, _ = w.Write(payload)
			}
		})

		listener, err := net.Listen("tcp", opts.Address)
		if err != nil {
			cancel()
			fn.Free()
			ctx.UnRef()
			return ctx.Throw(err.Error())
		}

		server := &http.Server{
			Addr:    opts.Address,
			Handler: mux,
			BaseContext: func(net.Listener) context.Context {
				return baseCtx
			},
		}
		go func() {
			err := server.Serve(listener)
			ctx.Channel <- func() {
				fn.Free()
				ctx.UnRef()
				if err != nil && !errors.Is(err, http.ErrServerClosed) {
					ctx.Throw2(err.Error())
				}
			}
		}()

		return map[string]interface{}{
			"close": func(args js.Arguments) interface{} {
				cancel()
				_ = server.Close()
				return nil
			},
		}
	})
}

func parseServer2Options(args js.Arguments) (server2Options, error) {
	opts := server2Options{MaxBodySize: defaultMaxBodySize}
	if args.Len() == 0 {
		return opts, errors.New("TypeError: listen address must be a string")
	}

	switch val := args.Get(0).(type) {
	case string:
		opts.Address = val
	case map[string]interface{}:
		if err := args.GetMap(0, &opts, js.FieldHooks{
			"MaxBodySize": coerceInt64,
		}); err != nil {
			return server2Options{}, err
		}
		if opts.MaxBodySize == 0 {
			opts.MaxBodySize = defaultMaxBodySize
		}
	default:
		return server2Options{}, errors.New("TypeError: listen address must be a string")
	}

	if strings.TrimSpace(opts.Address) == "" {
		return server2Options{}, errors.New("TypeError: listen address must be a string")
	}
	return opts, nil
}
