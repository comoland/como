package url

import (
	"strconv"
	"strings"
	"unicode/utf8"
)

type urlState int

const (
	stateSchemeStart urlState = iota
	stateScheme
	stateNoScheme
	stateSpecialRelativeOrAuthority
	statePathOrAuthority
	stateRelative
	stateRelativeSlash
	stateSpecialAuthoritySlashes
	stateSpecialAuthorityIgnoreSlashes
	stateAuthority
	stateHost
	statePort
	stateFile
	stateFileSlash
	stateFileHost
	statePathStart
	statePath
	stateOpaquePath
	stateQuery
	stateFragment
)

type urlParseResult int

const (
	urlParseContinue urlParseResult = iota
	urlParseStop
	urlParseFailure
)

type urlParser struct {
	input                 []rune
	pointer               int
	buffer                string
	base                  *whatwgURL
	url                   *whatwgURL
	state                 urlState
	stateOverride         string
	atFlag                bool
	arrFlag               bool
	passwordTokenSeenFlag bool
}

func asciiLowerRune(r rune) rune {
	if r >= 'A' && r <= 'Z' {
		return r + ('a' - 'A')
	}
	return r
}

func copyStringPointer(value *string) *string {
	if value == nil {
		return nil
	}
	return stringPointer(*value)
}

func copyIntPointer(value *int) *int {
	if value == nil {
		return nil
	}
	return intPointer(*value)
}

func parseWhatwgURL(input string, base *whatwgURL, target *whatwgURL, stateOverride string) (*whatwgURL, bool) {
	url := target
	if url == nil {
		url = &whatwgURL{}
		input = strings.TrimFunc(input, func(r rune) bool {
			return r <= 0x20
		})
	}

	input = strings.Map(func(r rune) rune {
		if r == '\t' || r == '\n' || r == '\r' {
			return -1
		}
		return r
	}, input)

	parser := &urlParser{
		input:         []rune(input),
		base:          base,
		url:           url,
		state:         stateSchemeStart,
		stateOverride: stateOverride,
	}
	if stateOverride != "" {
		switch stateOverride {
		case "scheme start":
			parser.state = stateSchemeStart
		case "host", "hostname":
			parser.state = stateHost
		case "port":
			parser.state = statePort
		case "path start":
			parser.state = statePathStart
		case "query":
			parser.state = stateQuery
		case "fragment":
			parser.state = stateFragment
		}
	}

	for parser.pointer <= len(parser.input) {
		c, eof := parser.current()
		switch parser.step(c, eof) {
		case urlParseFailure:
			return nil, false
		case urlParseStop:
			return parser.url, true
		}
		parser.pointer++
	}
	return parser.url, true
}

func (p *urlParser) current() (rune, bool) {
	c, ok := p.at(p.pointer)
	return c, !ok
}

func (p *urlParser) at(index int) (rune, bool) {
	if index < 0 || index >= len(p.input) {
		return 0, false
	}
	return p.input[index], true
}

func (p *urlParser) nextIs(value rune) bool {
	c, ok := p.at(p.pointer + 1)
	return ok && c == value
}

func (p *urlParser) step(c rune, eof bool) urlParseResult {
	switch p.state {
	case stateSchemeStart:
		return p.parseSchemeStart(c, eof)
	case stateScheme:
		return p.parseScheme(c, eof)
	case stateNoScheme:
		return p.parseNoScheme(c, eof)
	case stateSpecialRelativeOrAuthority:
		return p.parseSpecialRelativeOrAuthority(c, eof)
	case statePathOrAuthority:
		return p.parsePathOrAuthority(c, eof)
	case stateRelative:
		return p.parseRelative(c, eof)
	case stateRelativeSlash:
		return p.parseRelativeSlash(c, eof)
	case stateSpecialAuthoritySlashes:
		return p.parseSpecialAuthoritySlashes(c, eof)
	case stateSpecialAuthorityIgnoreSlashes:
		return p.parseSpecialAuthorityIgnoreSlashes(c, eof)
	case stateAuthority:
		return p.parseAuthority(c, eof)
	case stateHost:
		return p.parseHost(c, eof)
	case statePort:
		return p.parsePort(c, eof)
	case stateFile:
		return p.parseFile(c, eof)
	case stateFileSlash:
		return p.parseFileSlash(c, eof)
	case stateFileHost:
		return p.parseFileHost(c, eof)
	case statePathStart:
		return p.parsePathStart(c, eof)
	case statePath:
		return p.parsePath(c, eof)
	case stateOpaquePath:
		return p.parseOpaquePath(c, eof)
	case stateQuery:
		return p.parseQuery(c, eof)
	case stateFragment:
		return p.parseFragment(c, eof)
	}
	return urlParseFailure
}

func (p *urlParser) parseSchemeStart(c rune, eof bool) urlParseResult {
	if !eof && isASCIIAlphaRune(c) {
		p.buffer += string(asciiLowerRune(c))
		p.state = stateScheme
	} else if p.stateOverride == "" {
		p.state = stateNoScheme
		p.pointer--
	} else {
		return urlParseFailure
	}
	return urlParseContinue
}

func (p *urlParser) parseScheme(c rune, eof bool) urlParseResult {
	if !eof && (isASCIIAlphanumericRune(c) || c == '+' || c == '-' || c == '.') {
		p.buffer += string(asciiLowerRune(c))
		return urlParseContinue
	}
	if eof || c != ':' {
		if p.stateOverride != "" {
			return urlParseFailure
		}
		p.buffer = ""
		p.state = stateNoScheme
		p.pointer = -1
		return urlParseContinue
	}

	if p.stateOverride != "" {
		if p.url.isSpecial() != isSpecialScheme(p.buffer) {
			return urlParseStop
		}
		if (p.url.includesCredentials() || p.url.port != nil) && p.buffer == "file" {
			return urlParseStop
		}
		if p.url.scheme == "file" && p.url.host != nil && *p.url.host == "" {
			return urlParseStop
		}
	}

	p.url.scheme = p.buffer
	if p.stateOverride != "" {
		if port, ok := defaultPortForScheme(p.url.scheme); ok && p.url.port != nil && *p.url.port == port {
			p.url.port = nil
		}
		return urlParseStop
	}

	p.buffer = ""
	if p.url.scheme == "file" {
		p.state = stateFile
	} else if p.url.isSpecial() && p.base != nil && p.base.scheme == p.url.scheme {
		p.state = stateSpecialRelativeOrAuthority
	} else if p.url.isSpecial() {
		p.state = stateSpecialAuthoritySlashes
	} else if p.nextIs('/') {
		p.state = statePathOrAuthority
		p.pointer++
	} else {
		p.url.opaque = true
		p.url.opaquePath = ""
		p.url.path = nil
		p.state = stateOpaquePath
	}
	return urlParseContinue
}

func (p *urlParser) parseNoScheme(c rune, eof bool) urlParseResult {
	if p.base == nil || (p.base.opaque && (!eof && c != '#')) {
		return urlParseFailure
	}
	if p.base.opaque && !eof && c == '#' {
		p.url.scheme = p.base.scheme
		p.url.opaque = true
		p.url.opaquePath = p.base.opaquePath
		p.url.query = copyStringPointer(p.base.query)
		p.url.fragment = stringPointer("")
		p.state = stateFragment
		return urlParseContinue
	}
	if p.base.scheme == "file" {
		p.state = stateFile
		p.pointer--
	} else {
		p.state = stateRelative
		p.pointer--
	}
	return urlParseContinue
}

func (p *urlParser) parseSpecialRelativeOrAuthority(c rune, eof bool) urlParseResult {
	if !eof && c == '/' && p.nextIs('/') {
		p.state = stateSpecialAuthorityIgnoreSlashes
		p.pointer++
	} else {
		p.state = stateRelative
		p.pointer--
	}
	return urlParseContinue
}

func (p *urlParser) parsePathOrAuthority(c rune, eof bool) urlParseResult {
	if !eof && c == '/' {
		p.state = stateAuthority
	} else {
		p.state = statePath
		p.pointer--
	}
	return urlParseContinue
}

func (p *urlParser) parseRelative(c rune, eof bool) urlParseResult {
	p.url.scheme = p.base.scheme
	if !eof && c == '/' {
		p.state = stateRelativeSlash
	} else if !eof && p.url.isSpecial() && c == '\\' {
		p.state = stateRelativeSlash
	} else {
		p.url.username = p.base.username
		p.url.password = p.base.password
		p.url.host = copyStringPointer(p.base.host)
		p.url.port = copyIntPointer(p.base.port)
		p.url.path = append([]string(nil), p.base.path...)
		p.url.query = copyStringPointer(p.base.query)
		if !eof && c == '?' {
			p.url.query = stringPointer("")
			p.state = stateQuery
		} else if !eof && c == '#' {
			p.url.fragment = stringPointer("")
			p.state = stateFragment
		} else if !eof {
			p.url.query = nil
			p.shortenPath()
			p.state = statePath
			p.pointer--
		}
	}
	return urlParseContinue
}

func (p *urlParser) parseRelativeSlash(c rune, eof bool) urlParseResult {
	if !eof && p.url.isSpecial() && (c == '/' || c == '\\') {
		p.state = stateSpecialAuthorityIgnoreSlashes
	} else if !eof && c == '/' {
		p.state = stateAuthority
	} else {
		p.url.username = p.base.username
		p.url.password = p.base.password
		p.url.host = copyStringPointer(p.base.host)
		p.url.port = copyIntPointer(p.base.port)
		p.state = statePath
		p.pointer--
	}
	return urlParseContinue
}

func (p *urlParser) parseSpecialAuthoritySlashes(c rune, eof bool) urlParseResult {
	if !eof && c == '/' && p.nextIs('/') {
		p.state = stateSpecialAuthorityIgnoreSlashes
		p.pointer++
	} else {
		p.state = stateSpecialAuthorityIgnoreSlashes
		p.pointer--
	}
	return urlParseContinue
}

func (p *urlParser) parseSpecialAuthorityIgnoreSlashes(c rune, eof bool) urlParseResult {
	if eof || (c != '/' && c != '\\') {
		p.state = stateAuthority
		p.pointer--
	}
	return urlParseContinue
}

func (p *urlParser) parseAuthority(c rune, eof bool) urlParseResult {
	if !eof && c == '@' {
		if p.atFlag {
			p.buffer = "%40" + p.buffer
		}
		p.atFlag = true
		for _, r := range p.buffer {
			if r == ':' && !p.passwordTokenSeenFlag {
				p.passwordTokenSeenFlag = true
				continue
			}
			encoded := utf8PercentEncodeRune(r, isUserinfoPercentEncode)
			if p.passwordTokenSeenFlag {
				p.url.password += encoded
			} else {
				p.url.username += encoded
			}
		}
		p.buffer = ""
	} else if eof || c == '/' || c == '?' || c == '#' || (p.url.isSpecial() && c == '\\') {
		if p.atFlag && p.buffer == "" {
			return urlParseFailure
		}
		p.pointer -= utf8.RuneCountInString(p.buffer) + 1
		p.buffer = ""
		p.state = stateHost
	} else {
		p.buffer += string(c)
	}
	return urlParseContinue
}

func (p *urlParser) parseHost(c rune, eof bool) urlParseResult {
	if p.stateOverride != "" && p.url.scheme == "file" {
		p.pointer--
		p.state = stateFileHost
		return urlParseContinue
	}

	if !eof && c == ':' && !p.arrFlag {
		if p.buffer == "" {
			return urlParseFailure
		}
		if p.stateOverride == "hostname" {
			return urlParseStop
		}
		host, ok := parseWhatwgHost(p.buffer, !p.url.isSpecial())
		if !ok {
			return urlParseFailure
		}
		p.url.host = stringPointer(host)
		p.buffer = ""
		p.state = statePort
		return urlParseContinue
	}

	if eof || c == '/' || c == '?' || c == '#' || (p.url.isSpecial() && c == '\\') {
		p.pointer--
		if p.url.isSpecial() && p.buffer == "" {
			return urlParseFailure
		}
		if p.stateOverride != "" && p.buffer == "" && (p.url.includesCredentials() || p.url.port != nil) {
			return urlParseStop
		}
		host, ok := parseWhatwgHost(p.buffer, !p.url.isSpecial())
		if !ok {
			return urlParseFailure
		}
		p.url.host = stringPointer(host)
		p.buffer = ""
		p.state = statePathStart
		if p.stateOverride != "" {
			return urlParseStop
		}
		return urlParseContinue
	}

	if c == '[' {
		p.arrFlag = true
	} else if c == ']' {
		p.arrFlag = false
	}
	p.buffer += string(c)
	return urlParseContinue
}

func (p *urlParser) parsePort(c rune, eof bool) urlParseResult {
	if !eof && isASCIIDigitRune(c) {
		p.buffer += string(c)
		return urlParseContinue
	}
	if eof || c == '/' || c == '?' || c == '#' || (p.url.isSpecial() && c == '\\') || p.stateOverride != "" {
		if p.buffer != "" {
			port, err := strconv.ParseUint(p.buffer, 10, 64)
			if err != nil || port > 65535 {
				return urlParseFailure
			}
			if defaultPort, ok := defaultPortForScheme(p.url.scheme); ok && int(port) == defaultPort {
				p.url.port = nil
			} else {
				p.url.port = intPointer(int(port))
			}
			p.buffer = ""
		}
		if p.stateOverride != "" {
			return urlParseStop
		}
		p.state = statePathStart
		p.pointer--
		return urlParseContinue
	}
	return urlParseFailure
}

func (p *urlParser) parseFile(c rune, eof bool) urlParseResult {
	p.url.scheme = "file"
	p.url.host = stringPointer("")
	if !eof && (c == '/' || c == '\\') {
		p.state = stateFileSlash
	} else if p.base != nil && p.base.scheme == "file" {
		p.url.host = copyStringPointer(p.base.host)
		p.url.path = append([]string(nil), p.base.path...)
		p.url.query = copyStringPointer(p.base.query)
		if !eof && c == '?' {
			p.url.query = stringPointer("")
			p.state = stateQuery
		} else if !eof && c == '#' {
			p.url.fragment = stringPointer("")
			p.state = stateFragment
		} else if !eof {
			p.url.query = nil
			if !p.startsWithWindowsDriveLetter(p.pointer) {
				p.shortenPath()
			} else {
				p.url.path = nil
			}
			p.state = statePath
			p.pointer--
		}
	} else {
		p.state = statePath
		p.pointer--
	}
	return urlParseContinue
}

func (p *urlParser) parseFileSlash(c rune, eof bool) urlParseResult {
	if !eof && (c == '/' || c == '\\') {
		p.state = stateFileHost
	} else {
		if p.base != nil && p.base.scheme == "file" {
			if !p.startsWithWindowsDriveLetter(p.pointer) && len(p.base.path) > 0 && isNormalizedWindowsDriveLetter(p.base.path[0]) {
				p.url.path = append(p.url.path, p.base.path[0])
			}
			p.url.host = copyStringPointer(p.base.host)
		}
		p.state = statePath
		p.pointer--
	}
	return urlParseContinue
}

func (p *urlParser) parseFileHost(c rune, eof bool) urlParseResult {
	if eof || c == '/' || c == '\\' || c == '?' || c == '#' {
		p.pointer--
		if p.stateOverride == "" && isWindowsDriveLetterString(p.buffer) {
			p.state = statePath
		} else if p.buffer == "" {
			p.url.host = stringPointer("")
			if p.stateOverride != "" {
				return urlParseStop
			}
			p.state = statePathStart
		} else {
			host, ok := parseWhatwgHost(p.buffer, !p.url.isSpecial())
			if !ok {
				return urlParseFailure
			}
			if host == "localhost" {
				host = ""
			}
			p.url.host = stringPointer(host)
			if p.stateOverride != "" {
				return urlParseStop
			}
			p.buffer = ""
			p.state = statePathStart
		}
	} else {
		p.buffer += string(c)
	}
	return urlParseContinue
}

func (p *urlParser) parsePathStart(c rune, eof bool) urlParseResult {
	if p.url.isSpecial() {
		p.state = statePath
		if c != '/' && c != '\\' {
			p.pointer--
		}
	} else if p.stateOverride == "" && !eof && c == '?' {
		p.url.query = stringPointer("")
		p.state = stateQuery
	} else if p.stateOverride == "" && !eof && c == '#' {
		p.url.fragment = stringPointer("")
		p.state = stateFragment
	} else if !eof {
		p.state = statePath
		if c != '/' {
			p.pointer--
		}
	} else if p.stateOverride != "" && p.url.host == nil {
		p.url.path = append(p.url.path, "")
	}
	return urlParseContinue
}

func (p *urlParser) parsePath(c rune, eof bool) urlParseResult {
	special := p.url.isSpecial()
	isTerminator := eof || (!eof && c == '/') || (!eof && special && c == '\\') ||
		(p.stateOverride == "" && !eof && (c == '?' || c == '#'))
	if isTerminator {
		if isDoubleDotBuffer(p.buffer) {
			p.shortenPath()
			if c != '/' && !(special && c == '\\') {
				p.url.path = append(p.url.path, "")
			}
		} else if isSingleDotBuffer(p.buffer) && c != '/' && !(special && c == '\\') {
			p.url.path = append(p.url.path, "")
		} else if !isSingleDotBuffer(p.buffer) {
			if p.url.scheme == "file" && len(p.url.path) == 0 && isWindowsDriveLetterString(p.buffer) {
				p.buffer = string(p.buffer[0]) + ":"
			}
			p.url.path = append(p.url.path, p.buffer)
		}
		p.buffer = ""
		if !eof && c == '?' {
			p.url.query = stringPointer("")
			p.state = stateQuery
		} else if !eof && c == '#' {
			p.url.fragment = stringPointer("")
			p.state = stateFragment
		}
		return urlParseContinue
	}

	if c == '%' {
		first, okFirst := p.at(p.pointer + 1)
		second, okSecond := p.at(p.pointer + 2)
		if !okFirst || !okSecond || !isASCIIHexRune(first) || !isASCIIHexRune(second) {
			// Parse errors do not change the serialized value.
		}
	}
	p.buffer += utf8PercentEncodeRune(c, isPathPercentEncode)
	return urlParseContinue
}

func (p *urlParser) parseOpaquePath(c rune, eof bool) urlParseResult {
	if eof {
		return urlParseContinue
	}
	if c == '?' {
		p.url.query = stringPointer("")
		p.state = stateQuery
	} else if c == '#' {
		p.url.fragment = stringPointer("")
		p.state = stateFragment
	} else if c == ' ' {
		remaining, ok := p.at(p.pointer + 1)
		if ok && (remaining == '?' || remaining == '#') {
			p.url.opaquePath += "%20"
		} else {
			p.url.opaquePath += " "
		}
	} else {
		p.url.opaquePath += utf8PercentEncodeRune(c, isC0ControlPercentEncode)
	}
	return urlParseContinue
}

func (p *urlParser) parseQuery(c rune, eof bool) urlParseResult {
	if eof || (p.stateOverride == "" && c == '#') {
		predicate := isQueryPercentEncode
		if p.url.isSpecial() {
			predicate = isSpecialQueryPercentEncode
		}
		if p.url.query == nil {
			p.url.query = stringPointer("")
		}
		*p.url.query += utf8PercentEncodeString(p.buffer, predicate, false)
		p.buffer = ""
		if !eof && c == '#' {
			p.url.fragment = stringPointer("")
			p.state = stateFragment
		}
		return urlParseContinue
	}
	p.buffer += string(c)
	return urlParseContinue
}

func (p *urlParser) parseFragment(c rune, eof bool) urlParseResult {
	if !eof {
		if p.url.fragment == nil {
			p.url.fragment = stringPointer("")
		}
		*p.url.fragment += utf8PercentEncodeRune(c, isFragmentPercentEncode)
	}
	return urlParseContinue
}

func (p *urlParser) shortenPath() {
	if len(p.url.path) == 0 {
		return
	}
	if p.url.scheme == "file" && len(p.url.path) == 1 && isNormalizedWindowsDriveLetter(p.url.path[0]) {
		return
	}
	p.url.path = p.url.path[:len(p.url.path)-1]
}

func isSingleDotBuffer(buffer string) bool {
	lower := strings.ToLower(buffer)
	return lower == "." || lower == "%2e"
}

func isDoubleDotBuffer(buffer string) bool {
	lower := strings.ToLower(buffer)
	return lower == ".." || lower == "%2e." || lower == ".%2e" || lower == "%2e%2e"
}

func isWindowsDriveLetterRune(r rune) bool {
	return isASCIIAlphaRune(r)
}

func isWindowsDriveLetterCodePoints(first rune, second rune) bool {
	return isWindowsDriveLetterRune(first) && (second == ':' || second == '|')
}

func isWindowsDriveLetterString(value string) bool {
	runes := []rune(value)
	return len(runes) == 2 && isWindowsDriveLetterCodePoints(runes[0], runes[1])
}

func isNormalizedWindowsDriveLetter(value string) bool {
	runes := []rune(value)
	return len(runes) == 2 && isWindowsDriveLetterRune(runes[0]) && runes[1] == ':'
}

func (p *urlParser) startsWithWindowsDriveLetter(pointer int) bool {
	length := len(p.input) - pointer
	if length < 2 || !isWindowsDriveLetterCodePoints(p.input[pointer], p.input[pointer+1]) {
		return false
	}
	if length == 2 {
		return true
	}
	third := p.input[pointer+2]
	return third == '/' || third == '\\' || third == '?' || third == '#'
}
