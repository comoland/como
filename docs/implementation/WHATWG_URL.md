# WHATWG URL Parsing

## Overview

`lib/web` now implements the WHATWG URL Standard parsing state machine in Go
instead of relying on Go's `net/url` (RFC 3986). The JavaScript `URL` and
`URLSearchParams` classes keep their existing public API and the existing
component-offset buffer contract.

## Implementation

### Go parser

* `lib/web/url_parse_state.go` - the URL parser state machine, including the
  scheme, authority, host, port, file, path, opaque-path, query, and fragment
  states. It supports state overrides used by the component setters.
* `lib/web/url_parse_record.go` - the URL record, serializer, percent-encode
  sets, host parser (domain to ASCII, IPv4, IPv6), and component offsets.
* `lib/web/url_setters.go` - spec component setters for hash, host, hostname,
  password, pathname, port, protocol, search, and username.
* `lib/web/url.go` - native operations (`op_url_parse`,
  `op_url_parse_with_base`, `op_url_reparse`, and the search-params helpers)
  now delegate to the WHATWG parser.

The serializer still returns the flat 8-element offset buffer consumed by
`lib/web/js/url.js`:

```
[0] schemeEnd      [1] usernameEnd   [2] hostStart     [3] hostEnd
[4] port/no-port   [5] pathStart     [6] queryStart    [7] fragmentStart
```

Offsets are byte offsets into the serialized href. Successful serialization is
ASCII/percent-encoded, so Go byte offsets and JavaScript string indices agree.

### JavaScript layer

`lib/web/js/url.js` was adjusted for spec behaviour:

* `host` is built from the hostname plus the port, not from the path start.
* `search` and `hash` return an empty string for a bare `?` or `#`.
* `origin` returns `null` for `file:`, `data:`, and other non-special schemes,
  and derives the origin of `blob:` from its inner http(s) URL.
* Setter failures now leave the URL unchanged. `opUrlReparse` propagates the
  native error status instead of silently reading an empty serialization.

### String bridge fix

The native bridge previously converted strings with `JS_ToCString` /
`C.CString`, which truncates at the first NUL byte. URL parsing needs the full
string because NUL is a valid URL code point that must be percent-encoded.
`js/value.go` and `js/context.go` now use `JS_ToCStringLen` and
`JS_NewStringLen` so embedded NUL bytes survive Go <-> JavaScript conversion.

## Tests

* `tests/url.test.ts` - existing URL/URLSearchParams tests, updated for spec
  origin/pathname behaviour and extended with NUL and IPv4 normalisation cases.
* `tests/url-wpt.test.ts` - data-driven test for all 869 usable cases in the
  vendored WPT fixture `tests/fixtures/wpt-url/urltestdata.json` (596 successful
  parses and 273 expected failures). No cases are skipped.
* `lib/web/url_parse_test.go` - focused Go tests for normalisation, relative
  URLs, file paths, IDNA, IPv4/IPv6, NUL bytes, and invalid inputs.
* `tests/getstring.test.ts` - verifies embedded NUL bytes survive a native
  string round trip through the Go bridge.

Run:

```bash
go run . ./tests/url.test.ts
go run . ./tests/url-wpt.test.ts
go test ./lib/web
```

## Benchmark

`benchmark/url.bench.ts` benchmarks absolute/relative parsing, component
access, setters, and URLSearchParams. `scripts/run-bench.ts` now scans both
`./bench` and `./benchmark`.

```bash
BENCH_URL_ITERATIONS=5000 go run . ./scripts/run-bench.ts
```

## Known limitations

* URLSearchParams serialization still uses Go's `url.QueryEscape`; this is
  outside the parsing task and unchanged here.
* The parser is a direct state-machine port; error reporting remains internal
  and only success/failure is surfaced to JavaScript.
