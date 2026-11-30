package url

import "testing"

func TestParseWhatwgURL(t *testing.T) {
	tests := []struct {
		name  string
		input string
		base  string
		want  string
		fail  bool
	}{
		{"absolute", "https://example.com", "", "https://example.com/", false},
		{"credentials", "https://test:@test", "", "https://test@test/", false},
		{"empty password", "https://:@test", "", "https://test/", false},
		{"dot segments", "http://example.com/foo/./bar/../baz", "", "http://example.com/foo/baz", false},
		{"trailing dot", "http://example.com/foo/.", "", "http://example.com/foo/", false},
		{"non special empty host", "foo://", "http://example.org/foo/bar", "foo://", false},
		{"relative", "../baz", "http://example.org/foo/bar", "http://example.org/baz", false},
		{"opaque", "data:text/plain,hello", "", "data:text/plain,hello", false},
		{"file drive", "file:///C:/foo/../bar", "", "file:///C:/bar", false},
		{"ipv4 hex", "http://0x7f.1/", "", "http://127.0.0.1/", false},
		{"ipv6", "http://[::127.0.0.1]/", "", "http://[::7f00:1]/", false},
		{"idna", "http://b\u00fccher.example/", "", "http://xn--bcher-kva.example/", false},
		{"nul", "https://x/\x00y", "", "https://x/%00y", false},
		{"invalid ipv4", "http://1.2.3.08", "", "", true},
		{"invalid port", "http://f:b/c", "", "", true},
		{"invalid ipv6 port", "http://[1::2]:3:4", "", "", true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			var base *whatwgURL
			if tt.base != "" {
				var ok bool
				base, ok = parseWhatwgURL(tt.base, nil, nil, "")
				if !ok {
					t.Fatalf("base %q failed to parse", tt.base)
				}
			}

			parsed, ok := parseWhatwgURL(tt.input, base, nil, "")
			if tt.fail {
				if ok {
					t.Fatalf("expected failure, got %+v", parsed)
				}
				return
			}
			if !ok {
				t.Fatalf("unexpected failure for %q", tt.input)
			}
			serialized, _ := serializeWhatwgURL(parsed)
			if serialized != tt.want {
				t.Fatalf("got %q, want %q", serialized, tt.want)
			}
		})
	}
}
