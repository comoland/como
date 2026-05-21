package test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/comoland/como/core"
	"github.com/comoland/como/js"
)

func TestFetch(t *testing.T) {
	// Create a test server
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/test":
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(map[string]string{"message": "test response"})
		case "/redirect":
			http.Redirect(w, r, "/test", http.StatusFound)
		case "/error":
			w.WriteHeader(http.StatusInternalServerError)
			w.Write([]byte("error response"))
		case "/timeout":
			time.Sleep(2 * time.Second)
			w.Write([]byte("timeout response"))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer ts.Close()

	// Create a new context
	Loop, ctx := core.Como("")
	defer ctx.Free()

	// Test cases
	tests := []struct {
		name     string
		url      string
		options  map[string]interface{}
		expected interface{}
	}{
		{
			name: "GET request",
			url:  ts.URL + "/test",
			options: map[string]interface{}{
				"method": "GET",
			},
			expected: map[string]string{"message": "test response"},
		},
		{
			name: "POST request",
			url:  ts.URL + "/test",
			options: map[string]interface{}{
				"method": "POST",
				"body":   "test body",
			},
			expected: map[string]string{"message": "test response"},
		},
		{
			name: "Redirect",
			url:  ts.URL + "/redirect",
			options: map[string]interface{}{
				"redirect": "follow",
			},
			expected: map[string]string{"message": "test response"},
		},
		{
			name: "Error response",
			url:  ts.URL + "/error",
			options: map[string]interface{}{
				"method": "GET",
			},
			expected: "error response",
		},
		{
			name: "Timeout",
			url:  ts.URL + "/timeout",
			options: map[string]interface{}{
				"method": "GET",
			},
			expected: "timeout response",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			// Execute the fetch request
			ctx.Eval(fmt.Sprintf(`
				fetch("%s", %s)
					.then(res => res.text())
					.then(text => {
						try {
							const json = JSON.parse(text);
							globalThis.result = json;
						} catch {
							globalThis.result = text;
						}
					})
					.catch(err => {
						globalThis.result = err;
					});
			`, tt.url, toJSON(tt.options)))

			// Wait for the response
			Loop(func() {
				result := ctx.GlobalObject().Get("result")
				if result != tt.expected {
					t.Errorf("expected %v, got %v", tt.expected, result)
				}
			})
		})
	}
}

func TestHeaders(t *testing.T) {
	Loop, ctx := core.Como("")
	defer ctx.Free()

	// Test Headers constructor
	code := `
		const headers = new Headers({
			'Content-Type': 'application/json',
			'X-Custom': 'value'
		});

		headers.append('X-Custom', 'value2');
		headers.set('X-New', 'new-value');

		const result = {
			hasContentType: headers.has('Content-Type'),
			getContentType: headers.get('Content-Type'),
			getCustom: headers.get('X-Custom'),
			getNew: headers.get('X-New'),
			entries: Array.from(headers.entries()),
			keys: Array.from(headers.keys()),
			values: Array.from(headers.values())
		};

		globalThis.result = result;
	`

	ctx.Eval(code)

	// Wait for the response and verify headers
	Loop(func() {
		result := ctx.GlobalObject().Get("result").(js.Value)
		hasContentType := result.Get("hasContentType").(js.Value)
		if !hasContentType.IsBool() || hasContentType.String() != "true" {
			t.Error("Expected Content-Type header to exist")
		}
		if result.Get("getContentType").(js.Value).String() != "application/json" {
			t.Error("Expected Content-Type to be application/json")
		}
		if result.Get("getCustom").(js.Value).String() != "value, value2" {
			t.Error("Expected X-Custom to be value, value2")
		}
		if result.Get("getNew").(js.Value).String() != "new-value" {
			t.Error("Expected X-New to be new-value")
		}
	})
}

func TestFormData(t *testing.T) {
	code := `
		import * as ops from 'formdata.go';

		const id = ops.op_formdata_create();
		ops.op_formdata_append(id, {
			name: 'text',
			valueKind: 'text',
			text: 'value'
		});

		const encoded = ops.op_formdata_encode(id);
		ops.op_formdata_remove(id);

		globalThis.result = {
			contentType: encoded.contentType,
			size: encoded.bytes.byteLength
		};
	`

	Loop, ctx := core.ComoStr("test-formdata.js", code)
	defer ctx.Free()

	Loop(func() {
		result := ctx.GlobalObject().GetValue("result")
		if result.IsUndefined() || result.IsNull() {
			return
		}

		contentType := result.GetValue("contentType").String()
		if contentType == "" || !strings.Contains(contentType, "multipart/form-data") {
			t.Errorf("Expected multipart content type, got %q", contentType)
		}

		sizeGo := result.GetValue("size").ToGo()
		sizeValue, ok := sizeGo.(float64)
		if !ok {
			if intValue, intOk := sizeGo.(int64); intOk {
				sizeValue = float64(intValue)
				ok = true
			}
		}
		if !ok || sizeValue <= 0 {
			t.Error("Expected encoded FormData body to have non-zero size")
		}
	})
}

// Helper function to convert Go map to JSON string
func toJSON(v interface{}) string {
	if v == nil {
		return "undefined"
	}
	b, _ := json.Marshal(v)
	return string(b)
}
