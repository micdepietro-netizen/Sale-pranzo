package main

import (
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/pem"
	"fmt"
	"math/big"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

var key, _ = rsa.GenerateKey(rand.Reader, 2048)

// signedFolder is a folder with the files of release v3.1.0, signed with key,
// and the certificate of the key.
func signedFolder(t *testing.T) (dir, cert string) {
	t.Helper()
	dir = t.TempDir()
	sums := "# sale-pranzo v3.1.0\n"
	for _, arch := range []string{"amd64", "arm64"} {
		name := "sale-pranzo-installer-linux-" + arch
		put(t, filepath.Join(dir, name), []byte(arch))
		sums += fmt.Sprintf("%x  %s\n", sha256.Sum256([]byte(arch)), name)
	}
	h := sha256.Sum256([]byte(sums))
	sig, err := rsa.SignPKCS1v15(rand.Reader, key, crypto.SHA256, h[:])
	if err != nil {
		t.Fatal(err)
	}
	put(t, filepath.Join(dir, "SHA256SUMS"), []byte(sums))
	put(t, filepath.Join(dir, "SHA256SUMS.sig"), sig)
	tpl := &x509.Certificate{SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: "test"}, NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour)}
	der, err := x509.CreateCertificate(rand.Reader, tpl, tpl, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	cert = filepath.Join(t.TempDir(), "cert.pem")
	put(t, cert, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}))
	return dir, cert
}

func put(t *testing.T, path string, b []byte) {
	t.Helper()
	if err := os.WriteFile(path, b, 0o600); err != nil {
		t.Fatal(err)
	}
}

func command(args ...string) (int, string) {
	var out strings.Builder
	code := run(args, &out)
	return code, out.String()
}

func TestAcceptsTheFilesTheServerWouldAccept(t *testing.T) {
	dir, cert := signedFolder(t)
	if code, out := command("-cert", cert, "v3.1.0", dir); code != 0 || !strings.Contains(out, "v3.1.0: accepted") {
		t.Fatalf("exit %d: %s", code, out)
	}
}

func TestRefuses(t *testing.T) {
	tests := []struct {
		name    string
		version string
		change  func(t *testing.T, dir string)
		want    string
	}{
		{"another version", "v3.2.0", nil, "first line"},
		{"not a version", "3.1.0", nil, "vX.Y.Z"},
		{"altered checksums", "v3.1.0", func(t *testing.T, dir string) {
			put(t, filepath.Join(dir, "SHA256SUMS"), []byte("# sale-pranzo v3.1.0\n"))
		}, "wrong signature"},
		{"altered installer", "v3.1.0", func(t *testing.T, dir string) {
			put(t, filepath.Join(dir, "sale-pranzo-installer-linux-arm64"), []byte("other"))
		}, "wrong checksum"},
		{"missing signature", "v3.1.0", func(t *testing.T, dir string) {
			if err := os.Remove(filepath.Join(dir, "SHA256SUMS.sig")); err != nil {
				t.Fatal(err)
			}
		}, "has no SHA256SUMS.sig"},
		{"missing folder", "v3.1.0", func(t *testing.T, dir string) {
			if err := os.RemoveAll(dir); err != nil {
				t.Fatal(err)
			}
		}, "no such file"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			dir, cert := signedFolder(t)
			if tt.change != nil {
				tt.change(t, dir)
			}
			if code, out := command("-cert", cert, tt.version, dir); code != 1 || !strings.Contains(out, tt.want) {
				t.Fatalf("exit %d: %s", code, out)
			}
		})
	}
}

// Without -cert the key is the one built into the server, as in the LXC.
func TestUsesTheBuiltInCertificate(t *testing.T) {
	dir, _ := signedFolder(t)
	if code, out := command("v3.1.0", dir); code != 1 || !strings.Contains(out, "wrong signature") {
		t.Fatalf("exit %d: %s", code, out)
	}
}

func TestWrongUse(t *testing.T) {
	for _, args := range [][]string{{}, {"v3.1.0"}, {"-unknown"}} {
		if code, out := command(args...); code != 2 || !strings.Contains(out, "usage:") {
			t.Errorf("%q: exit %d: %s", args, code, out)
		}
	}
	if code, _ := command("-cert", filepath.Join(t.TempDir(), "none"), "v3.1.0", t.TempDir()); code != 1 {
		t.Errorf("unreadable certificate: exit %d", code)
	}
}

func TestNoTemporaryFolder(t *testing.T) {
	dir, cert := signedFolder(t)
	t.Setenv("TMPDIR", filepath.Join(dir, "none"))
	if code, out := command("-cert", cert, "v3.1.0", dir); code != 1 {
		t.Fatalf("exit %d: %s", code, out)
	}
}
