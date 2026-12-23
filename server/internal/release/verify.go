package release

import (
	"crypto"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	_ "embed"
	"encoding/pem"
	"errors"
	"fmt"
)

// EmbeddedCert is the certificate of the restaurant key, the same one that
// signs the APK.
//
//go:embed signing-cert.pem
var EmbeddedCert []byte

// Verify checks that sig is the RSA PKCS#1 v1.5 SHA-256 signature of sums made
// with the key of the certificate (PEM). The certificate dates are not
// checked: what is trusted is the key built into the program.
func Verify(cert, sums, sig []byte) error {
	block, _ := pem.Decode(cert)
	if block == nil {
		return errors.New("signing certificate: not PEM")
	}
	c, err := x509.ParseCertificate(block.Bytes)
	if err != nil {
		return fmt.Errorf("signing certificate: %w", err)
	}
	key, ok := c.PublicKey.(*rsa.PublicKey)
	if !ok {
		return errors.New("signing certificate: not an RSA key")
	}
	h := sha256.Sum256(sums)
	if err := rsa.VerifyPKCS1v15(key, crypto.SHA256, h[:], sig); err != nil {
		return fmt.Errorf("wrong signature: %w", err)
	}
	return nil
}
