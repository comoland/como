package url

import (
	"encoding/binary"
	"net/url"
	"strings"

	"github.com/comoland/como/js"
)

// ParseStatus represents the result of URL parsing
const (
	ParseStatusOk              = 0 // Success, href unchanged
	ParseStatusOkSerialization = 1 // Success, needs serialization
	ParseStatusErr             = 2 // Error
)

// UrlSetter constants - must match JavaScript layer
const (
	SetHash     = 0
	SetHost     = 1
	SetHostname = 2
	SetPassword = 3
	SetPathname = 4
	SetPort     = 5
	SetProtocol = 6
	SetSearch   = 7
	SetUsername = 8
)

const NoPort = 65536 // Represents "no port"

// writeURLOffsets writes the flat component offsets consumed by lib/web/js/url.js.
func writeURLOffsets(buf []byte, offsets urlOffsets) {
	values := [8]int{
		offsets.schemeEnd,
		offsets.usernameEnd,
		offsets.hostStart,
		offsets.hostEnd,
		offsets.port,
		offsets.pathStart,
		offsets.queryStart,
		offsets.fragmentStart,
	}
	for i, value := range values {
		offset := i * 4
		binary.LittleEndian.PutUint32(buf[offset:offset+4], uint32(value))
	}
}

func parseWhatwgURLForNative(input string, base *whatwgURL) (*whatwgURL, string, urlOffsets, bool) {
	parsed, ok := parseWhatwgURL(input, base, nil, "")
	if !ok {
		return nil, "", urlOffsets{}, false
	}
	serialized, offsets := serializeWhatwgURL(parsed)
	return parsed, serialized, offsets, true
}

func Register(ctx *js.Context) {
	mod := ctx.NewModule("web:url.go")

	// op_url_parse: Parse URL without base
	mod.Export("op_url_parse", func(args js.Arguments) interface{} {
		if args.Len() < 2 {
			return ctx.Throw("op_url_parse requires 2 arguments")
		}

		href, ok := args.Get(0).(string)
		if !ok {
			return ctx.Throw("First argument must be string (href)")
		}

		// Get the Uint32Array buffer
		buf, err := args.GetUnsafeBuffer(1)
		if err != nil {
			return ctx.Throw("Second argument must be Uint32Array")
		}
		if len(buf) < 32 { // 8 * 4 bytes
			return ctx.Throw("Buffer must be at least 32 bytes (Uint32Array with 8 elements)")
		}

		_, serialized, offsets, ok := parseWhatwgURLForNative(href, nil)
		if !ok {
			return map[string]interface{}{
				"status":        ParseStatusErr,
				"serialization": "",
			}
		}

		writeURLOffsets(buf, offsets)

		status := ParseStatusOk
		if serialized != href {
			status = ParseStatusOkSerialization
		}
		return map[string]interface{}{
			"status":        status,
			"serialization": serialized,
		}
	})

	// op_url_parse_with_base: Parse URL with base
	mod.Export("op_url_parse_with_base", func(args js.Arguments) interface{} {
		if args.Len() < 3 {
			return ctx.Throw("op_url_parse_with_base requires 3 arguments")
		}

		href, ok := args.Get(0).(string)
		if !ok {
			return ctx.Throw("First argument must be string (href)")
		}

		baseHref, ok := args.Get(1).(string)
		if !ok {
			return ctx.Throw("Second argument must be string (base)")
		}

		base, ok := parseWhatwgURL(baseHref, nil, nil, "")
		if !ok {
			return map[string]interface{}{
				"status":        ParseStatusErr,
				"serialization": "",
			}
		}

		// Get the Uint32Array buffer
		buf, err := args.GetUnsafeBuffer(2)
		if err != nil {
			return ctx.Throw("Third argument must be Uint32Array")
		}
		if len(buf) < 32 {
			return ctx.Throw("Buffer must be at least 32 bytes")
		}

		_, serialized, offsets, ok := parseWhatwgURLForNative(href, base)
		if !ok {
			return map[string]interface{}{
				"status":        ParseStatusErr,
				"serialization": "",
			}
		}

		writeURLOffsets(buf, offsets)
		status := ParseStatusOk
		if serialized != href {
			status = ParseStatusOkSerialization
		}
		return map[string]interface{}{
			"status":        status,
			"serialization": serialized,
		}
	})

	// op_url_reparse: Reparse URL after setting a component
	mod.Export("op_url_reparse", func(args js.Arguments) interface{} {
		if args.Len() < 4 {
			return ctx.Throw("op_url_reparse requires 4 arguments")
		}

		href, ok := args.Get(0).(string)
		if !ok {
			return ctx.Throw("First argument must be string (href)")
		}

		var setter int
		switch v := args.Get(1).(type) {
		case int:
			setter = v
		case int64:
			setter = int(v)
		case float64:
			setter = int(v)
		default:
			return ctx.Throw("Second argument must be number (setter)")
		}

		value, ok := args.Get(2).(string)
		if !ok {
			return ctx.Throw("Third argument must be string (value)")
		}

		// Get the Uint32Array buffer
		buf, err := args.GetUnsafeBuffer(3)
		if err != nil {
			return ctx.Throw("Fourth argument must be Uint32Array")
		}
		if len(buf) < 32 {
			return ctx.Throw("Buffer must be at least 32 bytes")
		}

		current, ok := parseWhatwgURL(href, nil, nil, "")
		if !ok {
			return map[string]interface{}{
				"status":        ParseStatusErr,
				"serialization": "",
			}
		}

		modified, ok := applyWhatwgURLSetter(current, setter, value)
		if !ok {
			return map[string]interface{}{
				"status":        ParseStatusErr,
				"serialization": "",
			}
		}

		serialized, offsets := serializeWhatwgURL(modified)
		writeURLOffsets(buf, offsets)
		return map[string]interface{}{
			"status":        ParseStatusOkSerialization,
			"serialization": serialized,
		}
	})

	// op_url_parse_search_params: Parse query string
	mod.Export("op_url_parse_search_params", func(args js.Arguments) interface{} {
		if args.Len() < 1 {
			return []interface{}{}
		}

		query, ok := args.Get(0).(string)
		if !ok {
			return []interface{}{}
		}

		// Remove leading '?' if present
		query = strings.TrimPrefix(query, "?")

		if query == "" {
			return []interface{}{}
		}

		// Parse query string manually to preserve order
		// url.ParseQuery uses a map which has random iteration order
		var pairs []interface{}
		for _, part := range strings.Split(query, "&") {
			if part == "" {
				continue
			}

			var key, value string
			if idx := strings.Index(part, "="); idx != -1 {
				key = part[:idx]
				value = part[idx+1:]
			} else {
				key = part
				value = ""
			}

			// URL decode key and value
			decodedKey, err := url.QueryUnescape(key)
			if err != nil {
				decodedKey = key
			}
			decodedValue, err := url.QueryUnescape(value)
			if err != nil {
				decodedValue = value
			}

			pairs = append(pairs, []interface{}{decodedKey, decodedValue})
		}

		return pairs
	})

	// op_url_stringify_search_params: Stringify search params
	mod.Export("op_url_stringify_search_params", func(args js.Arguments) interface{} {
		if args.Len() < 1 {
			return ""
		}

		pairsInterface, ok := args.Get(0).([]interface{})
		if !ok {
			return ""
		}

		var encoded strings.Builder
		first := true
		for _, pairInterface := range pairsInterface {
			pair, ok := pairInterface.([]interface{})
			if !ok || len(pair) != 2 {
				continue
			}

			key, ok1 := pair[0].(string)
			val, ok2 := pair[1].(string)
			if !ok1 || !ok2 {
				continue
			}

			if !first {
				encoded.WriteByte('&')
			}
			first = false
			encoded.WriteString(url.QueryEscape(key))
			encoded.WriteByte('=')
			encoded.WriteString(url.QueryEscape(val))
		}

		return encoded.String()
	})
}
