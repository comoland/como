package url

import (
	"strings"
)

// applyWhatwgURLSetter mirrors the URL Standard's component setters. A setter
// either mutates the clone and reports success, or leaves the original URL
// untouched and reports failure.
func applyWhatwgURLSetter(u *whatwgURL, setter int, value string) (*whatwgURL, bool) {
	next := u.clone()
	switch setter {
	case SetHash:
		if value == "" {
			next.fragment = nil
			return next, true
		}
		value = strings.TrimPrefix(value, "#")
		next.fragment = stringPointer("")
		return parseWhatwgURL(value, nil, next, "fragment")

	case SetHost:
		if next.opaque {
			return next, true
		}
		return parseWhatwgURL(value, nil, next, "host")

	case SetHostname:
		if next.opaque {
			return next, true
		}
		return parseWhatwgURL(value, nil, next, "hostname")

	case SetPassword:
		if next.cannotHaveUsernamePasswordPort() {
			return next, true
		}
		next.password = utf8PercentEncodeString(value, isUserinfoPercentEncode, false)
		return next, true

	case SetPathname:
		if next.opaque {
			return next, true
		}
		next.path = nil
		return parseWhatwgURL(value, nil, next, "path start")

	case SetPort:
		if next.cannotHaveUsernamePasswordPort() {
			return next, true
		}
		if value == "" {
			next.port = nil
			return next, true
		}
		return parseWhatwgURL(value, nil, next, "port")

	case SetProtocol:
		return parseWhatwgURL(value+":", nil, next, "scheme start")

	case SetSearch:
		if value == "" {
			next.query = nil
			return next, true
		}
		value = strings.TrimPrefix(value, "?")
		next.query = stringPointer("")
		return parseWhatwgURL(value, nil, next, "query")

	case SetUsername:
		if next.cannotHaveUsernamePasswordPort() {
			return next, true
		}
		next.username = utf8PercentEncodeString(value, isUserinfoPercentEncode, false)
		return next, true
	}
	return nil, false
}
