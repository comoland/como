package web

import (
	"crypto"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha1"
	"crypto/sha256"
	"crypto/sha512"
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"hash"
	"math/big"

	"github.com/comoland/como/js"

	"crypto/x509"
)

type CryptoBackend struct {
	ctx *js.Context
}

func wholeInt(v interface{}) (int, bool) {
	switch n := v.(type) {
	case int64:
		return int(n), true
	case float64:
		if n == float64(int64(n)) {
			return int(n), true
		}
	}
	return 0, false
}

// NewCryptoBackend creates a new crypto backend
func NewCryptoBackend(ctx *js.Context) *CryptoBackend {
	return &CryptoBackend{ctx: ctx}
}

// GenerateKey generates cryptographic keys
func (cb *CryptoBackend) GenerateKey(algorithm string, extractable bool, keyUsages []string, obj js.Value) (interface{}, error) {
	switch algorithm {
	case "RSASSA-PKCS1-v1_5", "RSA-OAEP":
		if !obj.IsObject() {
			return nil, fmt.Errorf("algorithm argument must be an object: %s", obj)
		}

		bit, ok := wholeInt(obj.Get("modulusLength"))
		if !ok {
			return nil, fmt.Errorf("modulusLength must be an integer")
		}
		return cb.generateRSAKey(bit, extractable, keyUsages)
	case "ECDSA":
		return cb.generateECDSAKey(elliptic.P256(), extractable, keyUsages)
	case "AES-GCM", "AES-CBC", "AES-CTR":
		return cb.generateAESKey(algorithm, extractable, keyUsages)
	default:
		return nil, fmt.Errorf("unsupported algorithm: %s", algorithm)
	}
}

// Sign signs data with a private key
func (cb *CryptoBackend) Sign(algorithm string, key interface{}, data []byte) ([]byte, error) {
	switch algorithm {
	case "RSASSA-PKCS1-v1_5":
		return cb.signRSA(key, data)
	case "ECDSA":
		return cb.signECDSA(key, data)
	default:
		return nil, fmt.Errorf("unsupported signing algorithm: %s", algorithm)
	}
}

// Verify verifies a signature
func (cb *CryptoBackend) Verify(algorithm string, key interface{}, signature, data []byte) (bool, error) {
	switch algorithm {
	case "RSASSA-PKCS1-v1_5":
		return cb.verifyRSA(key, signature, data)
	case "ECDSA":
		return cb.verifyECDSA(key, signature, data)
	default:
		return false, fmt.Errorf("unsupported verification algorithm: %s", algorithm)
	}
}

// Encrypt encrypts data
func (cb *CryptoBackend) Encrypt(algorithm string, key interface{}, data, iv []byte) ([]byte, error) {
	switch algorithm {
	case "AES-GCM":
		return cb.encryptAESGCM(key, data, iv)
	case "AES-CBC":
		return cb.encryptAESCBC(key, data, iv)
	case "RSA-OAEP":
		return cb.encryptRSAOAEP(key, data)
	default:
		return nil, fmt.Errorf("unsupported encryption algorithm: %s", algorithm)
	}
}

// Decrypt decrypts data
func (cb *CryptoBackend) Decrypt(algorithm string, key interface{}, data, iv []byte) ([]byte, error) {
	switch algorithm {
	case "AES-GCM":
		return cb.decryptAESGCM(key, data, iv)
	case "AES-CBC":
		return cb.decryptAESCBC(key, data, iv)
	case "RSA-OAEP":
		return cb.decryptRSAOAEP(key, data)
	default:
		return nil, fmt.Errorf("unsupported decryption algorithm: %s", algorithm)
	}
}

// Digest creates a hash digest
func (cb *CryptoBackend) Digest(algorithm string, data []byte) ([]byte, error) {
	var h hash.Hash
	switch algorithm {
	case "SHA-1":
		h = sha1.New()
	case "SHA-256":
		h = sha256.New()
	case "SHA-384":
		h = sha512.New384()
	case "SHA-512":
		h = sha512.New()
	default:
		return nil, fmt.Errorf("unsupported digest algorithm: %s", algorithm)
	}

	h.Write(data)
	return h.Sum(nil), nil
}

// ImportKey imports a key from the given format and key data.
// format: "raw", "pkcs8", or "spki". algorithmObj is the JS algorithm object (name, optional length/namedCurve).
func (cb *CryptoBackend) ImportKey(format string, keyData []byte, algorithmObj js.Value, extractable bool, keyUsages []string) (map[string]interface{}, error) {
	algoName := ""
	if algorithmObj.IsObject() {
		if n := algorithmObj.GetValue("name"); n.IsString() {
			algoName = n.String()
		}
	}
	if algoName == "" {
		return nil, fmt.Errorf("algorithm must be an object with a name property")
	}

	switch format {
	case "raw":
		return cb.importKeyRaw(keyData, algoName, extractable, keyUsages)
	case "spki":
		return cb.importKeySPKI(keyData, algoName, extractable, keyUsages)
	case "pkcs8":
		return cb.importKeyPKCS8(keyData, algoName, extractable, keyUsages)
	case "jwk":
		return cb.importKeyJWK(keyData, algorithmObj, extractable, keyUsages)
	default:
		return nil, fmt.Errorf("unsupported key format: %s", format)
	}
}

func (cb *CryptoBackend) importKeyRaw(keyData []byte, algoName string, extractable bool, keyUsages []string) (map[string]interface{}, error) {
	switch algoName {
	case "AES-GCM", "AES-CBC", "AES-CTR":
		// AES key must be 16, 24, or 32 bytes
		if n := len(keyData); n != 16 && n != 24 && n != 32 {
			return nil, fmt.Errorf("AES key length must be 16, 24, or 32 bytes, got %d", n)
		}
		return map[string]interface{}{
			"type":        "secret",
			"extractable": extractable,
			"algorithm":   algoName,
			"usages":      keyUsages,
			"key":         keyData,
		}, nil
	default:
		return nil, fmt.Errorf("raw import not supported for algorithm: %s", algoName)
	}
}

func (cb *CryptoBackend) importKeySPKI(keyData []byte, algoName string, extractable bool, keyUsages []string) (map[string]interface{}, error) {
	pub, err := x509.ParsePKIXPublicKey(keyData)
	if err != nil {
		return nil, fmt.Errorf("failed to parse SPKI public key: %w", err)
	}
	switch k := pub.(type) {
	case *rsa.PublicKey:
		if algoName != "RSASSA-PKCS1-v1_5" && algoName != "RSA-OAEP" {
			return nil, fmt.Errorf("algorithm %s does not match RSA public key", algoName)
		}
		b, err := json.Marshal(k)
		if err != nil {
			return nil, err
		}
		return map[string]interface{}{
			"type":        "public",
			"extractable": extractable,
			"algorithm":   "RSA",
			"usages":      keyUsages,
			"key":         string(b),
		}, nil
	case *ecdsa.PublicKey:
		if algoName != "ECDSA" {
			return nil, fmt.Errorf("algorithm %s does not match ECDSA public key", algoName)
		}
		if k.Curve != elliptic.P256() {
			return nil, fmt.Errorf("only P-256 curve is supported")
		}
		b, err := json.Marshal(map[string]interface{}{
			"curve": "P-256",
			"x":     base64.StdEncoding.EncodeToString(k.X.Bytes()),
			"y":     base64.StdEncoding.EncodeToString(k.Y.Bytes()),
		})
		if err != nil {
			return nil, err
		}
		return map[string]interface{}{
			"type":        "public",
			"extractable": extractable,
			"algorithm":   "ECDSA",
			"usages":      keyUsages,
			"key":         string(b),
		}, nil
	default:
		return nil, fmt.Errorf("unsupported public key type: %T", pub)
	}
}

func (cb *CryptoBackend) importKeyPKCS8(keyData []byte, algoName string, extractable bool, keyUsages []string) (map[string]interface{}, error) {
	priv, err := x509.ParsePKCS8PrivateKey(keyData)
	if err != nil {
		return nil, fmt.Errorf("failed to parse PKCS8 private key: %w", err)
	}
	switch k := priv.(type) {
	case *rsa.PrivateKey:
		if algoName != "RSASSA-PKCS1-v1_5" && algoName != "RSA-OAEP" {
			return nil, fmt.Errorf("algorithm %s does not match RSA private key", algoName)
		}
		b, err := json.Marshal(k)
		if err != nil {
			return nil, err
		}
		return map[string]interface{}{
			"type":        "private",
			"extractable": extractable,
			"algorithm":   "RSA",
			"usages":      keyUsages,
			"key":         string(b),
		}, nil
	case *ecdsa.PrivateKey:
		if algoName != "ECDSA" {
			return nil, fmt.Errorf("algorithm %s does not match ECDSA private key", algoName)
		}
		if k.Curve != elliptic.P256() {
			return nil, fmt.Errorf("only P-256 curve is supported")
		}
		b, err := json.Marshal(map[string]interface{}{
			"curve": "P-256",
			"x":     base64.StdEncoding.EncodeToString(k.PublicKey.X.Bytes()),
			"y":     base64.StdEncoding.EncodeToString(k.PublicKey.Y.Bytes()),
			"d":     base64.StdEncoding.EncodeToString(k.D.Bytes()),
		})
		if err != nil {
			return nil, err
		}
		return map[string]interface{}{
			"type":        "private",
			"extractable": extractable,
			"algorithm":   "ECDSA",
			"usages":      keyUsages,
			"key":         string(b),
		}, nil
	default:
		return nil, fmt.Errorf("unsupported private key type: %T", priv)
	}
}

// importKeyJWK imports a key from JWK. keyData is the raw bytes of the JWK JSON (or we accept object via ctx).
func (cb *CryptoBackend) importKeyJWK(keyData []byte, algorithmObj js.Value, extractable bool, keyUsages []string) (map[string]interface{}, error) {
	var jwk map[string]interface{}
	if err := json.Unmarshal(keyData, &jwk); err != nil {
		return nil, fmt.Errorf("invalid JWK JSON: %w", err)
	}
	kty, _ := jwk["kty"].(string)
	if kty == "" {
		return nil, fmt.Errorf("JWK missing kty")
	}
	switch kty {
	case "oct":
		return cb.importKeyJWKOct(jwk, algorithmObj, extractable, keyUsages)
	case "RSA":
		return cb.importKeyJWKRSA(jwk, algorithmObj, extractable, keyUsages)
	case "EC":
		return cb.importKeyJWKEC(jwk, algorithmObj, extractable, keyUsages)
	default:
		return nil, fmt.Errorf("unsupported JWK kty: %s", kty)
	}
}

func (cb *CryptoBackend) importKeyJWKOct(jwk map[string]interface{}, algorithmObj js.Value, extractable bool, keyUsages []string) (map[string]interface{}, error) {
	raw, ok := jwk["k"].(string)
	if !ok {
		return nil, fmt.Errorf("JWK oct missing k")
	}
	keyData, err := base64.RawURLEncoding.DecodeString(raw)
	if err != nil {
		return nil, fmt.Errorf("JWK k: %w", err)
	}
	algoName := "AES-GCM"
	if algorithmObj.IsObject() {
		if n := algorithmObj.GetValue("name"); n.IsString() {
			algoName = n.String()
		}
	}
	return cb.importKeyRaw(keyData, algoName, extractable, keyUsages)
}

func (cb *CryptoBackend) importKeyJWKRSA(jwk map[string]interface{}, algorithmObj js.Value, extractable bool, keyUsages []string) (map[string]interface{}, error) {
	// JWK can be public (n, e) or private (n, e, d, p, q, dp, dq, qi, ...)
	getB64 := func(key string) (*big.Int, error) {
		s, ok := jwk[key].(string)
		if !ok {
			return nil, fmt.Errorf("JWK missing %s", key)
		}
		b, err := base64.RawURLEncoding.DecodeString(s)
		if err != nil {
			return nil, err
		}
		return new(big.Int).SetBytes(b), nil
	}
	n, err := getB64("n")
	if err != nil {
		return nil, err
	}
	e, err := getB64("e")
	if err != nil {
		return nil, err
	}
	if !e.IsInt64() {
		return nil, fmt.Errorf("RSA exponent e too large")
	}
	exp := int(e.Int64())
	if exp <= 0 {
		return nil, fmt.Errorf("invalid RSA exponent e")
	}
	pub := &rsa.PublicKey{N: n, E: exp}
	if d, ok := jwk["d"].(string); ok && d != "" {
		// private key
		D, err := getB64("d")
		if err != nil {
			return nil, err
		}
		priv := &rsa.PrivateKey{PublicKey: *pub, D: D}
		// Optional: P, Q for CRT; we don't need them for Sign/Decrypt if we have D
		b, err := json.Marshal(priv)
		if err != nil {
			return nil, err
		}
		return map[string]interface{}{
			"type":        "private",
			"extractable": extractable,
			"algorithm":   "RSA",
			"usages":      keyUsages,
			"key":         string(b),
		}, nil
	}
	b, err := json.Marshal(pub)
	if err != nil {
		return nil, err
	}
	return map[string]interface{}{
		"type":        "public",
		"extractable": extractable,
		"algorithm":   "RSA",
		"usages":      keyUsages,
		"key":         string(b),
	}, nil
}

func (cb *CryptoBackend) importKeyJWKEC(jwk map[string]interface{}, algorithmObj js.Value, extractable bool, keyUsages []string) (map[string]interface{}, error) {
	crv, _ := jwk["crv"].(string)
	if crv != "P-256" {
		return nil, fmt.Errorf("only P-256 curve is supported, got %s", crv)
	}
	getB64 := func(key string) ([]byte, error) {
		s, ok := jwk[key].(string)
		if !ok {
			return nil, fmt.Errorf("JWK EC missing %s", key)
		}
		return base64.RawURLEncoding.DecodeString(s)
	}
	x, err := getB64("x")
	if err != nil {
		return nil, err
	}
	y, err := getB64("y")
	if err != nil {
		return nil, err
	}
	pub := &ecdsa.PublicKey{
		Curve: elliptic.P256(),
		X:     new(big.Int).SetBytes(x),
		Y:     new(big.Int).SetBytes(y),
	}
	if d, ok := jwk["d"].(string); ok && d != "" {
		db, err := base64.RawURLEncoding.DecodeString(d)
		if err != nil {
			return nil, err
		}
		priv := &ecdsa.PrivateKey{
			PublicKey: *pub,
			D:         new(big.Int).SetBytes(db),
		}
		b, err := json.Marshal(map[string]interface{}{
			"curve": "P-256",
			"x":     base64.StdEncoding.EncodeToString(priv.PublicKey.X.Bytes()),
			"y":     base64.StdEncoding.EncodeToString(priv.PublicKey.Y.Bytes()),
			"d":     base64.StdEncoding.EncodeToString(priv.D.Bytes()),
		})
		if err != nil {
			return nil, err
		}
		return map[string]interface{}{
			"type":        "private",
			"extractable": extractable,
			"algorithm":   "ECDSA",
			"usages":      keyUsages,
			"key":         string(b),
		}, nil
	}
	b, err := json.Marshal(map[string]interface{}{
		"curve": "P-256",
		"x":     base64.StdEncoding.EncodeToString(pub.X.Bytes()),
		"y":     base64.StdEncoding.EncodeToString(pub.Y.Bytes()),
	})
	if err != nil {
		return nil, err
	}
	return map[string]interface{}{
		"type":        "public",
		"extractable": extractable,
		"algorithm":   "ECDSA",
		"usages":      keyUsages,
		"key":         string(b),
	}, nil
}

// GetRandomValues fills an array with cryptographically random values
func (cb *CryptoBackend) GetRandomValues(array []byte) error {
	_, err := rand.Read(array)
	return err
}

// Helper methods for RSA operations
func (cb *CryptoBackend) generateRSAKey(bits int, extractable bool, keyUsages []string) (map[string]interface{}, error) {
	privateKey, err := rsa.GenerateKey(rand.Reader, bits)
	if err != nil {
		return nil, err
	}

	publicKey := &privateKey.PublicKey

	// Convert to JSON-serializable format
	publicKeyBytes, err := json.Marshal(publicKey)
	if err != nil {
		return nil, err
	}

	privateKeyBytes, err := json.Marshal(privateKey)
	if err != nil {
		return nil, err
	}

	return map[string]interface{}{
		"publicKey": map[string]interface{}{
			"type":        "public",
			"extractable": extractable,
			"algorithm":   "RSA",
			"usages":      keyUsages,
			"key":         string(publicKeyBytes),
		},
		"privateKey": map[string]interface{}{
			"type":        "private",
			"extractable": extractable,
			"algorithm":   "RSA",
			"usages":      keyUsages,
			"key":         string(privateKeyBytes),
		},
	}, nil
}

func (cb *CryptoBackend) signRSA(key interface{}, data []byte) ([]byte, error) {
	keyMap, ok := key.(map[string]interface{})
	if !ok {
		return nil, fmt.Errorf("invalid key format")
	}

	keyData, ok := keyMap["key"].(string)
	if !ok {
		return nil, fmt.Errorf("invalid key data")
	}

	var privateKey rsa.PrivateKey
	err := json.Unmarshal([]byte(keyData), &privateKey)
	if err != nil {
		return nil, err
	}

	h := sha256.New()
	h.Write(data)
	hashed := h.Sum(nil)

	return rsa.SignPKCS1v15(rand.Reader, &privateKey, crypto.SHA256, hashed)
}

func (cb *CryptoBackend) verifyRSA(key interface{}, signature, data []byte) (bool, error) {
	keyMap, ok := key.(map[string]interface{})
	if !ok {
		return false, fmt.Errorf("invalid key format")
	}

	keyData, ok := keyMap["key"].(string)
	if !ok {
		return false, fmt.Errorf("invalid key data")
	}

	var publicKey rsa.PublicKey
	err := json.Unmarshal([]byte(keyData), &publicKey)
	if err != nil {
		return false, err
	}

	h := sha256.New()
	h.Write(data)
	hashed := h.Sum(nil)

	err = rsa.VerifyPKCS1v15(&publicKey, crypto.SHA256, hashed, signature)
	if err == rsa.ErrVerification {
		return false, nil
	}
	return err == nil, err
}

func (cb *CryptoBackend) encryptRSAOAEP(key interface{}, data []byte) ([]byte, error) {
	keyMap, ok := key.(map[string]interface{})
	if !ok {
		return nil, fmt.Errorf("invalid key format")
	}

	keyData, ok := keyMap["key"].(string)
	if !ok {
		return nil, fmt.Errorf("invalid key data")
	}

	var publicKey rsa.PublicKey
	err := json.Unmarshal([]byte(keyData), &publicKey)
	if err != nil {
		return nil, err
	}

	return rsa.EncryptOAEP(sha256.New(), rand.Reader, &publicKey, data, nil)
}

func (cb *CryptoBackend) decryptRSAOAEP(key interface{}, data []byte) ([]byte, error) {
	keyMap, ok := key.(map[string]interface{})
	if !ok {
		return nil, fmt.Errorf("invalid key format")
	}

	keyData, ok := keyMap["key"].(string)
	if !ok {
		return nil, fmt.Errorf("invalid key data")
	}

	var privateKey rsa.PrivateKey
	err := json.Unmarshal([]byte(keyData), &privateKey)
	if err != nil {
		return nil, err
	}

	return rsa.DecryptOAEP(sha256.New(), rand.Reader, &privateKey, data, nil)
}

// Helper methods for ECDSA operations
func (cb *CryptoBackend) generateECDSAKey(curve elliptic.Curve, extractable bool, keyUsages []string) (map[string]interface{}, error) {
	privateKey, err := ecdsa.GenerateKey(curve, rand.Reader)
	if err != nil {
		return nil, err
	}

	// Extract key components manually to avoid elliptic.Curve serialization issues
	publicKeyData := map[string]interface{}{
		"curve": "P-256", // We only support P-256 for now
		"x":     privateKey.PublicKey.X.Bytes(),
		"y":     privateKey.PublicKey.Y.Bytes(),
	}

	privateKeyData := map[string]interface{}{
		"curve": "P-256", // We only support P-256 for now
		"x":     privateKey.PublicKey.X.Bytes(),
		"y":     privateKey.PublicKey.Y.Bytes(),
		"d":     privateKey.D.Bytes(),
	}

	// Convert to JSON-serializable format
	publicKeyBytes, err := json.Marshal(publicKeyData)
	if err != nil {
		return nil, err
	}

	privateKeyBytes, err := json.Marshal(privateKeyData)
	if err != nil {
		return nil, err
	}

	return map[string]interface{}{
		"publicKey": map[string]interface{}{
			"type":        "public",
			"extractable": extractable,
			"algorithm":   "ECDSA",
			"usages":      keyUsages,
			"key":         string(publicKeyBytes),
		},
		"privateKey": map[string]interface{}{
			"type":        "private",
			"extractable": extractable,
			"algorithm":   "ECDSA",
			"usages":      keyUsages,
			"key":         string(privateKeyBytes),
		},
	}, nil
}

func (cb *CryptoBackend) signECDSA(key interface{}, data []byte) ([]byte, error) {
	keyMap, ok := key.(map[string]interface{})
	if !ok {
		return nil, fmt.Errorf("invalid key format: expected map, got %T", key)
	}

	keyData, ok := keyMap["key"].(string)
	if !ok {
		return nil, fmt.Errorf("invalid key format: missing 'key' field or not a string")
	}

	// Parse the key components
	var keyComponents map[string]interface{}
	err := json.Unmarshal([]byte(keyData), &keyComponents)
	if err != nil {
		return nil, fmt.Errorf("failed to parse key data: %v", err)
	}

	// Extract and decode the private key component 'd'
	dStr, ok := keyComponents["d"].(string)
	if !ok {
		return nil, fmt.Errorf("invalid private key format: missing 'd' component")
	}
	dBytes, err := base64.StdEncoding.DecodeString(dStr)
	if err != nil {
		return nil, fmt.Errorf("failed to decode 'd' component: %v", err)
	}

	// Extract and decode the public key components
	xStr, ok := keyComponents["x"].(string)
	if !ok {
		return nil, fmt.Errorf("invalid private key format: missing 'x' component")
	}
	xBytes, err := base64.StdEncoding.DecodeString(xStr)
	if err != nil {
		return nil, fmt.Errorf("failed to decode 'x' component: %v", err)
	}

	yStr, ok := keyComponents["y"].(string)
	if !ok {
		return nil, fmt.Errorf("invalid private key format: missing 'y' component")
	}
	yBytes, err := base64.StdEncoding.DecodeString(yStr)
	if err != nil {
		return nil, fmt.Errorf("failed to decode 'y' component: %v", err)
	}

	// Reconstruct the private key
	privateKey := &ecdsa.PrivateKey{
		PublicKey: ecdsa.PublicKey{
			Curve: elliptic.P256(),
			X:     new(big.Int).SetBytes(xBytes),
			Y:     new(big.Int).SetBytes(yBytes),
		},
		D: new(big.Int).SetBytes(dBytes),
	}

	h := sha256.New()
	h.Write(data)
	hashed := h.Sum(nil)

	r, s, err := ecdsa.Sign(rand.Reader, privateKey, hashed)
	if err != nil {
		return nil, err
	}

	// Encode signature as R || S
	sig := make([]byte, 64)
	rBytes := r.Bytes()
	sBytes := s.Bytes()
	copy(sig[32-len(rBytes):], rBytes)
	copy(sig[64-len(sBytes):], sBytes)

	return sig, nil
}

func (cb *CryptoBackend) verifyECDSA(key interface{}, signature, data []byte) (bool, error) {
	keyMap, ok := key.(map[string]interface{})
	if !ok {
		return false, fmt.Errorf("invalid key format")
	}

	keyData, ok := keyMap["key"].(string)
	if !ok {
		return false, fmt.Errorf("invalid key data")
	}

	// Parse the key components
	var keyComponents map[string]interface{}
	err := json.Unmarshal([]byte(keyData), &keyComponents)
	if err != nil {
		return false, fmt.Errorf("failed to parse key data: %v", err)
	}

	// Extract and decode the public key components
	xStr, ok := keyComponents["x"].(string)
	if !ok {
		return false, fmt.Errorf("invalid public key format: missing 'x' component")
	}
	xBytes, err := base64.StdEncoding.DecodeString(xStr)
	if err != nil {
		return false, fmt.Errorf("failed to decode 'x' component: %v", err)
	}

	yStr, ok := keyComponents["y"].(string)
	if !ok {
		return false, fmt.Errorf("invalid public key format: missing 'y' component")
	}
	yBytes, err := base64.StdEncoding.DecodeString(yStr)
	if err != nil {
		return false, fmt.Errorf("failed to decode 'y' component: %v", err)
	}

	// Reconstruct the public key
	publicKey := &ecdsa.PublicKey{
		Curve: elliptic.P256(),
		X:     new(big.Int).SetBytes(xBytes),
		Y:     new(big.Int).SetBytes(yBytes),
	}

	if len(signature) != 64 {
		return false, fmt.Errorf("invalid signature length")
	}

	h := sha256.New()
	h.Write(data)
	hashed := h.Sum(nil)

	r := new(big.Int).SetBytes(signature[:32])
	s := new(big.Int).SetBytes(signature[32:])

	return ecdsa.Verify(publicKey, hashed, r, s), nil
}

// Helper methods for AES operations
func (cb *CryptoBackend) generateAESKey(algorithm string, extractable bool, keyUsages []string) (map[string]interface{}, error) {
	key := make([]byte, 32) // 256-bit key
	if _, err := rand.Read(key); err != nil {
		return nil, err
	}

	return map[string]interface{}{
		"type":        "secret",
		"extractable": extractable,
		"algorithm":   algorithm,
		"usages":      keyUsages,
		"key":         key,
	}, nil
}

func (cb *CryptoBackend) encryptAESGCM(key interface{}, data, iv []byte) ([]byte, error) {
	keyMap, ok := key.(map[string]interface{})
	if !ok {
		return nil, fmt.Errorf("invalid key format")
	}

	keyBytes, ok := keyMap["key"].([]byte)
	if !ok {
		return nil, fmt.Errorf("invalid key data")
	}

	block, err := aes.NewCipher(keyBytes)
	if err != nil {
		return nil, err
	}

	aesGCM, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}

	return aesGCM.Seal(nil, iv, data, nil), nil
}

func (cb *CryptoBackend) decryptAESGCM(key interface{}, data, iv []byte) ([]byte, error) {
	keyMap, ok := key.(map[string]interface{})
	if !ok {
		return nil, fmt.Errorf("invalid key format")
	}

	keyBytes, ok := keyMap["key"].([]byte)
	if !ok {
		return nil, fmt.Errorf("invalid key data")
	}

	block, err := aes.NewCipher(keyBytes)
	if err != nil {
		return nil, err
	}

	aesGCM, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}

	return aesGCM.Open(nil, iv, data, nil)
}

func (cb *CryptoBackend) encryptAESCBC(key interface{}, data, iv []byte) ([]byte, error) {
	keyMap, ok := key.(map[string]interface{})
	if !ok {
		return nil, fmt.Errorf("invalid key format")
	}

	keyBytes, ok := keyMap["key"].([]byte)
	if !ok {
		return nil, fmt.Errorf("invalid key data")
	}

	block, err := aes.NewCipher(keyBytes)
	if err != nil {
		return nil, err
	}

	// PKCS7 padding
	padding := aes.BlockSize - (len(data) % aes.BlockSize)
	paddedData := make([]byte, len(data)+padding)
	copy(paddedData, data)
	for i := len(data); i < len(paddedData); i++ {
		paddedData[i] = byte(padding)
	}

	ciphertext := make([]byte, len(paddedData))
	mode := cipher.NewCBCEncrypter(block, iv)
	mode.CryptBlocks(ciphertext, paddedData)

	return ciphertext, nil
}

func (cb *CryptoBackend) decryptAESCBC(key interface{}, data, iv []byte) ([]byte, error) {
	keyMap, ok := key.(map[string]interface{})
	if !ok {
		return nil, fmt.Errorf("invalid key format")
	}

	keyBytes, ok := keyMap["key"].([]byte)
	if !ok {
		return nil, fmt.Errorf("invalid key data")
	}

	block, err := aes.NewCipher(keyBytes)
	if err != nil {
		return nil, err
	}

	plaintext := make([]byte, len(data))
	mode := cipher.NewCBCDecrypter(block, iv)
	mode.CryptBlocks(plaintext, data)

	// Remove PKCS7 padding
	padding := int(plaintext[len(plaintext)-1])
	if padding > aes.BlockSize || padding == 0 {
		return nil, fmt.Errorf("invalid padding")
	}

	return plaintext[:len(plaintext)-padding], nil
}

// cryptoModule initializes the crypto module
func registerCrypto(ctx *js.Context) {

	mod := ctx.NewModule("web:crypto.go")

	// Create crypto backend
	backend := NewCryptoBackend(ctx)

	// Generate key function
	mod.Export("generateKey", func(args js.Arguments) interface{} {
		if args.Len() < 3 {
			return ctx.Throw("generateKey requires at least 3 arguments")
		}

		algorithm, isString := args.Get(0).(string)
		if !isString {
			return ctx.Throw("First argument must be a string")
		}

		extractable, isBool := args.Get(1).(bool)
		if !isBool {
			return ctx.Throw("Second argument must be a boolean")
		}

		keyUsages := make([]string, 0)
		if args.Len() > 2 {
			if usages, ok := args.Get(2).([]interface{}); ok {
				for _, usage := range usages {
					if usageStr, ok := usage.(string); ok {
						keyUsages = append(keyUsages, usageStr)
					}
				}
			}
		}

		return ctx.Async(func(async js.Promise) {
			result, err := backend.GenerateKey(algorithm, extractable, keyUsages, args.GetValue(3))
			if err != nil {
				async.Reject(err.Error())
				return
			}
			async.Resolve(result)
		})
	})

	// ImportKey function
	mod.Export("importKey", func(args js.Arguments) interface{} {
		if args.Len() < 5 {
			return ctx.Throw("importKey requires format, keyData, algorithm, extractable, keyUsages")
		}
		format, ok := args.Get(0).(string)
		if !ok {
			return ctx.Throw("format must be a string (raw, pkcs8, spki, jwk)")
		}
		extractable, ok := args.Get(3).(bool)
		if !ok {
			return ctx.Throw("extractable must be a boolean")
		}
		var keyUsages []string
		if usages, ok := args.Get(4).([]interface{}); ok {
			for _, u := range usages {
				if s, ok := u.(string); ok {
					keyUsages = append(keyUsages, s)
				}
			}
		}
		algorithmObj := args.GetValue(2)

		var keyData []byte
		if format == "jwk" {
			jwkGo := ctx.JsToGoValue(args.GetValue(1))
			var err error
			keyData, err = json.Marshal(jwkGo)
			if err != nil {
				return ctx.Throw("keyData for jwk must be a JsonWebKey object: " + err.Error())
			}
		} else {
			var err error
			keyData, err = args.GetSafeBuffer(1)
			if err != nil {
				return ctx.Throw("keyData must be a BufferSource (ArrayBuffer or TypedArray)")
			}
		}

		return ctx.Async(func(async js.Promise) {
			result, err := backend.ImportKey(format, keyData, algorithmObj, extractable, keyUsages)
			if err != nil {
				async.Reject(err.Error())
				return
			}
			async.Resolve(result)
		})
	})

	// Sign function
	mod.Export("sign", func(args js.Arguments) interface{} {
		if args.Len() < 3 {
			return ctx.Throw("sign requires at least 3 arguments")
		}

		algorithm, isString := args.Get(0).(string)
		if !isString {
			return ctx.Throw("First argument must be a string")
		}

		key := args.Get(1)
		data, err := args.GetSafeBuffer(2)
		if err != nil {
			return ctx.Throw("Third argument must be a buffer")
		}

		return ctx.Async(func(async js.Promise) {
			result, err := backend.Sign(algorithm, key, data)
			if err != nil {
				async.Reject(err.Error())
				return
			}
			async.Resolve(result)
		})
	})

	// Verify function
	mod.Export("verify", func(args js.Arguments) interface{} {
		if args.Len() < 4 {
			return ctx.Throw("verify requires at least 4 arguments")
		}

		algorithm, isString := args.Get(0).(string)
		if !isString {
			return ctx.Throw("First argument must be a string")
		}

		key := args.Get(1)
		signature, err := args.GetSafeBuffer(2)
		if err != nil {
			return ctx.Throw("Third argument must be a buffer")
		}

		data, err := args.GetSafeBuffer(3)
		if err != nil {
			return ctx.Throw("Fourth argument must be a buffer")
		}

		return ctx.Async(func(async js.Promise) {
			result, err := backend.Verify(algorithm, key, signature, data)
			if err != nil {
				async.Reject(err.Error())
				return
			}
			async.Resolve(result)
		})
	})

	// Encrypt function
	mod.Export("encrypt", func(args js.Arguments) interface{} {
		if args.Len() < 4 {
			return ctx.Throw("encrypt requires at least 4 arguments")
		}

		algorithm, isString := args.Get(0).(string)
		if !isString {
			return ctx.Throw("First argument must be a string")
		}

		key := args.Get(1)
		data, err := args.GetSafeBuffer(2)
		if err != nil {
			return ctx.Throw("Third argument must be a buffer")
		}

		iv, err := args.GetSafeBuffer(3)
		if err != nil {
			return ctx.Throw("Fourth argument must be a buffer")
		}

		return ctx.Async(func(async js.Promise) {
			result, err := backend.Encrypt(algorithm, key, data, iv)
			if err != nil {
				async.Reject(err.Error())
				return
			}
			async.Resolve(result)
		})
	})

	// Decrypt function
	mod.Export("decrypt", func(args js.Arguments) interface{} {
		if args.Len() < 4 {
			return ctx.Throw("decrypt requires at least 4 arguments")
		}

		algorithm, isString := args.Get(0).(string)
		if !isString {
			return ctx.Throw("First argument must be a string")
		}

		key := args.Get(1)
		data, err := args.GetSafeBuffer(2)
		if err != nil {
			return ctx.Throw("Third argument must be a buffer")
		}

		iv, err := args.GetSafeBuffer(3)
		if err != nil {
			return ctx.Throw("Fourth argument must be a buffer")
		}

		return ctx.Async(func(async js.Promise) {
			result, err := backend.Decrypt(algorithm, key, data, iv)
			if err != nil {
				async.Reject(err.Error())
				return
			}
			async.Resolve(result)
		})
	})

	// Digest function
	mod.Export("digest", func(args js.Arguments) interface{} {
		if args.Len() < 2 {
			return ctx.Throw("digest requires at least 2 arguments")
		}

		algorithm, isString := args.Get(0).(string)
		if !isString {
			return ctx.Throw("First argument must be a string")
		}

		data, err := args.GetSafeBuffer(1)
		if err != nil {
			return ctx.Throw("Second argument must be a buffer")
		}

		return ctx.Async(func(async js.Promise) {
			result, err := backend.Digest(algorithm, data)
			if err != nil {
				async.Reject(err.Error())
				return
			}
			async.Resolve(result)
		})
	})

	// GetRandomValues function
	mod.Export("getRandomValues", func(args js.Arguments) interface{} {
		if args.Len() < 1 {
			return ctx.Throw("getRandomValues requires at least 1 argument")
		}

		// Get the array argument
		arrayArg := args.Get(0)
		if arrayArg == nil {
			return ctx.Throw("First argument must be a buffer")
		}

		// Try to get as buffer first
		array, err := args.GetSafeBuffer(0)
		if err != nil {
			// If not a buffer, try to get as interface{} and convert
			if arr, ok := arrayArg.([]byte); ok {
				array = arr
			} else {
				// Try to get as a slice of interface{}
				if arr, ok := arrayArg.([]interface{}); ok {
					array = make([]byte, len(arr))
					for i, v := range arr {
						if num, ok := v.(int64); ok {
							array[i] = byte(num)
						} else if num, ok := v.(float64); ok {
							array[i] = byte(num)
						} else {
							return ctx.Throw("Array elements must be numbers")
						}
					}
				} else {
					// Try to get as a Uint8Array-like object
					if obj, ok := arrayArg.(map[string]interface{}); ok {
						if buffer, ok := obj["buffer"].([]byte); ok {
							array = buffer
						} else {
							return ctx.Throw("First argument must be a buffer or array")
						}
					} else {
						return ctx.Throw("First argument must be a buffer or array")
					}
				}
			}
		}

		// If we still don't have a valid array, try to create one
		if array == nil {
			// Try to get the length and create a new array
			if obj, ok := arrayArg.(map[string]interface{}); ok {
				if length, ok := obj["length"].(int64); ok {
					array = make([]byte, length)
				} else {
					return ctx.Throw("Could not determine array length")
				}
			} else {
				return ctx.Throw("First argument must be a buffer or array")
			}
		}

		err = backend.GetRandomValues(array)
		if err != nil {
			return ctx.Throw(err.Error())
		}

		return array
	})
}
