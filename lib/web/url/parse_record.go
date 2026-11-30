package url

import (
	"strconv"
	"strings"
	"unicode/utf8"

	"golang.org/x/net/idna"
)

// whatwgURL is a parsed URL record that follows the WHATWG URL Standard.
// The JavaScript URL class reads the flat component offsets produced by
// serializeWhatwgURL, so the layout here deliberately mirrors the spec model.
type whatwgURL struct {
	scheme     string
	username   string
	password   string
	host       *string
	port       *int
	path       []string
	opaque     bool
	opaquePath string
	query      *string
	fragment   *string
}

func stringPointer(value string) *string {
	return &value
}

func intPointer(value int) *int {
	return &value
}

func (u *whatwgURL) clone() *whatwgURL {
	copyURL := *u
	if u.host != nil {
		copyURL.host = stringPointer(*u.host)
	}
	if u.port != nil {
		copyURL.port = intPointer(*u.port)
	}
	if u.query != nil {
		copyURL.query = stringPointer(*u.query)
	}
	if u.fragment != nil {
		copyURL.fragment = stringPointer(*u.fragment)
	}
	copyURL.path = append([]string(nil), u.path...)
	return &copyURL
}

func (u *whatwgURL) isSpecial() bool {
	return isSpecialScheme(u.scheme)
}

func (u *whatwgURL) cannotHaveUsernamePasswordPort() bool {
	return u.host == nil || *u.host == "" || u.scheme == "file"
}

func (u *whatwgURL) includesCredentials() bool {
	return u.username != "" || u.password != ""
}

type urlOffsets struct {
	schemeEnd     int
	usernameEnd   int
	hostStart     int
	hostEnd       int
	port          int
	pathStart     int
	queryStart    int
	fragmentStart int
}

func serializeWhatwgURL(u *whatwgURL) (string, urlOffsets) {
	var builder strings.Builder
	offsets := urlOffsets{port: NoPort}

	builder.WriteString(u.scheme)
	builder.WriteByte(':')
	offsets.schemeEnd = builder.Len()
	offsets.usernameEnd = builder.Len()
	offsets.hostStart = builder.Len()
	offsets.hostEnd = builder.Len()
	offsets.pathStart = builder.Len()

	if u.host != nil {
		builder.WriteString("//")
		offsets.usernameEnd = builder.Len()
		if u.username != "" || u.password != "" {
			builder.WriteString(u.username)
			if u.password != "" {
				builder.WriteByte(':')
				builder.WriteString(u.password)
			}
			builder.WriteByte('@')
			offsets.usernameEnd = builder.Len()
		}
		offsets.hostStart = builder.Len()
		builder.WriteString(*u.host)
		offsets.hostEnd = builder.Len()
		if u.port != nil {
			offsets.port = *u.port
			builder.WriteByte(':')
			builder.WriteString(strconv.Itoa(*u.port))
		}
		offsets.pathStart = builder.Len()
	} else if !u.opaque && len(u.path) > 1 && u.path[0] == "" {
		// Keep serialization from looking like a network-path reference.
		builder.WriteString("/.")
		offsets.pathStart = builder.Len()
	}

	if u.opaque {
		builder.WriteString(u.opaquePath)
	} else {
		for _, segment := range u.path {
			builder.WriteByte('/')
			builder.WriteString(segment)
		}
	}

	if u.query != nil {
		offsets.queryStart = builder.Len()
		builder.WriteByte('?')
		builder.WriteString(*u.query)
	}
	if u.fragment != nil {
		offsets.fragmentStart = builder.Len()
		builder.WriteByte('#')
		builder.WriteString(*u.fragment)
	}

	return builder.String(), offsets
}

// Special schemes and their default ports.
func isSpecialScheme(scheme string) bool {
	switch scheme {
	case "ftp", "file", "http", "https", "ws", "wss":
		return true
	}
	return false
}

func defaultPortForScheme(scheme string) (int, bool) {
	switch scheme {
	case "ftp":
		return 21, true
	case "http", "ws":
		return 80, true
	case "https", "wss":
		return 443, true
	}
	return 0, false
}

func isASCIIAlphaRune(r rune) bool {
	return (r >= 'A' && r <= 'Z') || (r >= 'a' && r <= 'z')
}

func isASCIIDigitRune(r rune) bool {
	return r >= '0' && r <= '9'
}

func isASCIIAlphanumericRune(r rune) bool {
	return isASCIIAlphaRune(r) || isASCIIDigitRune(r)
}

func isASCIIHexRune(r rune) bool {
	return isASCIIDigitRune(r) || (r >= 'A' && r <= 'F') || (r >= 'a' && r <= 'f')
}

func isASCIIHexByte(b byte) bool {
	return (b >= '0' && b <= '9') || (b >= 'A' && b <= 'F') || (b >= 'a' && b <= 'f')
}

func isASCIIDigitByte(b byte) bool {
	return b >= '0' && b <= '9'
}

func hexValueByte(b byte) byte {
	switch {
	case b >= '0' && b <= '9':
		return b - '0'
	case b >= 'A' && b <= 'F':
		return b - 'A' + 10
	default:
		return b - 'a' + 10
	}
}

// Percent-encoding sets from the URL Standard.
func isC0ControlPercentEncode(b byte) bool {
	return b <= 0x1F || b > 0x7E
}

func isFragmentPercentEncode(b byte) bool {
	switch b {
	case ' ', '"', '<', '>', '`':
		return true
	}
	return isC0ControlPercentEncode(b)
}

func isQueryPercentEncode(b byte) bool {
	switch b {
	case ' ', '"', '#', '<', '>':
		return true
	}
	return isC0ControlPercentEncode(b)
}

func isSpecialQueryPercentEncode(b byte) bool {
	return isQueryPercentEncode(b) || b == '\''
}

func isPathPercentEncode(b byte) bool {
	switch b {
	case '?', '`', '{', '}', '^':
		return true
	}
	return isQueryPercentEncode(b)
}

func isUserinfoPercentEncode(b byte) bool {
	switch b {
	case '/', ':', ';', '=', '@', '[', '\\', ']', '|':
		return true
	}
	return isPathPercentEncode(b)
}

func isComponentPercentEncode(b byte) bool {
	switch b {
	case '$', '%', '&', '+', ',':
		return true
	}
	return isUserinfoPercentEncode(b)
}

func isURLEncodedPercentEncode(b byte) bool {
	switch b {
	case '!', '\'', '(', ')', '~':
		return true
	}
	return isComponentPercentEncode(b)
}

func percentEncodeByte(b byte) string {
	const hex = "0123456789ABCDEF"
	return string([]byte{'%', hex[b>>4], hex[b&0x0F]})
}

func utf8PercentEncodeRune(r rune, predicate func(byte) bool) string {
	var builder strings.Builder
	for _, b := range []byte(string(r)) {
		if predicate(b) {
			builder.WriteString(percentEncodeByte(b))
		} else {
			builder.WriteByte(b)
		}
	}
	return builder.String()
}

func utf8PercentEncodeString(input string, predicate func(byte) bool, spaceAsPlus bool) string {
	var builder strings.Builder
	for _, r := range input {
		if spaceAsPlus && r == ' ' {
			builder.WriteByte('+')
			continue
		}
		builder.WriteString(utf8PercentEncodeRune(r, predicate))
	}
	return builder.String()
}

func percentDecodeString(input string) []byte {
	bytes := []byte(input)
	output := make([]byte, 0, len(bytes))
	for i := 0; i < len(bytes); i++ {
		if bytes[i] == '%' && i+2 < len(bytes) && isASCIIHexByte(bytes[i+1]) && isASCIIHexByte(bytes[i+2]) {
			output = append(output, hexValueByte(bytes[i+1])<<4|hexValueByte(bytes[i+2]))
			i += 2
			continue
		}
		output = append(output, bytes[i])
	}
	return output
}

func decodeUTF8WithoutBOM(bytes []byte) string {
	var builder strings.Builder
	for len(bytes) > 0 {
		r, size := utf8.DecodeRune(bytes)
		if r == utf8.RuneError && size == 1 {
			builder.WriteRune('\uFFFD')
			bytes = bytes[1:]
			continue
		}
		builder.WriteRune(r)
		bytes = bytes[size:]
	}
	return builder.String()
}

var whatwgIDNAProfile = idna.New(
	idna.MapForLookup(),
	idna.CheckHyphens(false),
	idna.StrictDomainName(false),
	idna.BidiRule(),
	idna.CheckJoiners(true),
	idna.Transitional(false),
	idna.VerifyDNSLength(false),
)

func domainToASCII(domain string) (string, bool) {
	if domain == "" {
		return "", false
	}
	ascii, err := whatwgIDNAProfile.ToASCII(domain)
	if err != nil || ascii == "" {
		return "", false
	}
	if containsForbiddenDomainCodePoint(ascii) {
		return "", false
	}
	return ascii, true
}

func containsForbiddenHostCodePoint(value string) bool {
	for _, r := range value {
		switch r {
		case 0x00, '\t', '\n', '\r', ' ', '#', '/', ':', '<', '>', '?', '@', '[', '\\', ']', '^', '|':
			return true
		}
	}
	return false
}

func containsForbiddenDomainCodePoint(value string) bool {
	if containsForbiddenHostCodePoint(value) {
		return true
	}
	for _, r := range value {
		if r <= 0x1F || r == '%' || r == 0x7F {
			return true
		}
	}
	return false
}

func parseWhatwgHost(input string, opaque bool) (string, bool) {
	if strings.HasPrefix(input, "[") {
		if !strings.HasSuffix(input, "]") {
			return "", false
		}
		address, ok := parseIPv6Address(input[1 : len(input)-1])
		if !ok {
			return "", false
		}
		return "[" + serializeIPv6Address(address) + "]", true
	}
	if opaque {
		if containsForbiddenHostCodePoint(input) {
			return "", false
		}
		return utf8PercentEncodeString(input, isC0ControlPercentEncode, false), true
	}

	domain := decodeUTF8WithoutBOM(percentDecodeString(input))
	ascii, ok := domainToASCII(domain)
	if !ok {
		return "", false
	}
	if endsInANumber(ascii) {
		address, ok := parseIPv4Address(ascii)
		if !ok {
			return "", false
		}
		return serializeIPv4Address(address), true
	}
	return ascii, true
}

func parseIPv4Number(input string) (uint64, bool) {
	if input == "" {
		return 0, false
	}
	base := 10
	if len(input) >= 2 && input[0] == '0' && (input[1] == 'x' || input[1] == 'X') {
		input = input[2:]
		base = 16
	} else if len(input) >= 2 && input[0] == '0' {
		input = input[1:]
		base = 8
	}
	if input == "" {
		return 0, true
	}
	for i := 0; i < len(input); i++ {
		b := input[i]
		valid := false
		switch base {
		case 8:
			valid = b >= '0' && b <= '7'
		case 10:
			valid = b >= '0' && b <= '9'
		case 16:
			valid = isASCIIHexByte(b)
		}
		if !valid {
			return 0, false
		}
	}
	value, err := strconv.ParseUint(input, base, 64)
	if err != nil {
		return 0, false
	}
	return value, true
}

func parseIPv4Address(input string) (uint32, bool) {
	parts := strings.Split(input, ".")
	if len(parts) > 1 && parts[len(parts)-1] == "" {
		parts = parts[:len(parts)-1]
	}
	if len(parts) > 4 {
		return 0, false
	}

	numbers := make([]uint64, 0, len(parts))
	for _, part := range parts {
		number, ok := parseIPv4Number(part)
		if !ok {
			return 0, false
		}
		numbers = append(numbers, number)
	}
	for i := 0; i < len(numbers)-1; i++ {
		if numbers[i] > 255 {
			return 0, false
		}
	}
	limit := uint64(1) << (8 * (5 - len(numbers)))
	if numbers[len(numbers)-1] >= limit {
		return 0, false
	}

	ipv4 := numbers[len(numbers)-1]
	for i, number := range numbers[:len(numbers)-1] {
		ipv4 += number << (8 * (3 - i))
	}
	if ipv4 > 0xFFFFFFFF {
		return 0, false
	}
	return uint32(ipv4), true
}

func serializeIPv4Address(address uint32) string {
	return strconv.FormatUint(uint64(address>>24), 10) + "." +
		strconv.FormatUint(uint64((address>>16)&0xFF), 10) + "." +
		strconv.FormatUint(uint64((address>>8)&0xFF), 10) + "." +
		strconv.FormatUint(uint64(address&0xFF), 10)
}

func endsInANumber(input string) bool {
	parts := strings.Split(input, ".")
	if parts[len(parts)-1] == "" {
		if len(parts) == 1 {
			return false
		}
		parts = parts[:len(parts)-1]
	}
	last := parts[len(parts)-1]
	if last == "" {
		return false
	}
	if _, ok := parseIPv4Number(last); ok {
		return true
	}

	allDigits := true
	for i := 0; i < len(last); i++ {
		if last[i] < '0' || last[i] > '9' {
			allDigits = false
			break
		}
	}
	if allDigits {
		return true
	}

	base := 10
	digits := last
	if len(last) >= 2 && last[0] == '0' && (last[1] == 'x' || last[1] == 'X') {
		base = 16
		digits = last[2:]
	} else if len(last) >= 2 && last[0] == '0' {
		base = 8
		digits = last[1:]
	}
	if digits == "" {
		return false
	}
	for i := 0; i < len(digits); i++ {
		b := digits[i]
		if base == 16 {
			if !isASCIIHexByte(b) {
				return false
			}
			continue
		}
		if b < '0' || b > '9' || (base == 8 && b > '7') {
			return false
		}
	}
	return true
}

func parseIPv6Address(input string) ([8]uint16, bool) {
	var address [8]uint16
	in := []byte(input)
	pieceIndex := 0
	compress := -1
	pointer := 0

	if pointer < len(in) && in[pointer] == ':' {
		if pointer+1 >= len(in) || in[pointer+1] != ':' {
			return address, false
		}
		pointer += 2
		pieceIndex++
		compress = pieceIndex
	}

	for pointer < len(in) {
		if pieceIndex == 8 {
			return address, false
		}
		if in[pointer] == ':' {
			if compress != -1 {
				return address, false
			}
			pointer++
			pieceIndex++
			compress = pieceIndex
			continue
		}

		value := 0
		length := 0
		for length < 4 && pointer < len(in) && isASCIIHexByte(in[pointer]) {
			value = value*0x10 + int(hexValueByte(in[pointer]))
			pointer++
			length++
		}

		if pointer < len(in) && in[pointer] == '.' {
			if length == 0 {
				return address, false
			}
			pointer -= length
			if pieceIndex > 6 {
				return address, false
			}
			numbersSeen := 0
			for pointer < len(in) {
				ipv4Piece := -1
				if numbersSeen > 0 {
					if in[pointer] == '.' && numbersSeen < 4 {
						pointer++
					} else {
						return address, false
					}
				}
				if pointer >= len(in) || !isASCIIDigitByte(in[pointer]) {
					return address, false
				}
				for pointer < len(in) && isASCIIDigitByte(in[pointer]) {
					number := int(in[pointer] - '0')
					if ipv4Piece == -1 {
						ipv4Piece = number
					} else if ipv4Piece == 0 {
						return address, false
					} else {
						ipv4Piece = ipv4Piece*10 + number
					}
					if ipv4Piece > 255 {
						return address, false
					}
					pointer++
				}
				address[pieceIndex] = address[pieceIndex]*0x100 + uint16(ipv4Piece)
				numbersSeen++
				if numbersSeen == 2 || numbersSeen == 4 {
					pieceIndex++
				}
			}
			if numbersSeen != 4 {
				return address, false
			}
			break
		} else if pointer < len(in) && in[pointer] == ':' {
			pointer++
			if pointer >= len(in) {
				return address, false
			}
		} else if pointer < len(in) {
			return address, false
		}

		address[pieceIndex] = uint16(value)
		pieceIndex++
	}

	if compress != -1 {
		swaps := pieceIndex - compress
		pieceIndex = 7
		for pieceIndex != 0 && swaps > 0 {
			address[compress+swaps-1], address[pieceIndex] = address[pieceIndex], address[compress+swaps-1]
			pieceIndex--
			swaps--
		}
	} else if pieceIndex != 8 {
		return address, false
	}

	return address, true
}

func serializeIPv6Address(address [8]uint16) string {
	compress := -1
	bestSize := 1
	for i := 0; i < 8; {
		if address[i] != 0 {
			i++
			continue
		}
		j := i
		for j < 8 && address[j] == 0 {
			j++
		}
		if j-i > bestSize {
			bestSize = j - i
			compress = i
		}
		i = j
	}

	var builder strings.Builder
	for i := 0; i < 8; i++ {
		if compress != -1 && i >= compress && i < compress+bestSize {
			if i == compress {
				builder.WriteString("::")
			}
			continue
		}
		if builder.Len() > 0 && (compress == -1 || i != compress+bestSize) {
			builder.WriteByte(':')
		}
		builder.WriteString(strconv.FormatUint(uint64(address[i]), 16))
	}
	return builder.String()
}
