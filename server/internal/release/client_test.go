package release

import (
	"context"
	"crypto"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"math/big"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
)

const asset = "sale-pranzo-installer-linux-amd64"

func certFor(t *testing.T, pub, priv any) []byte {
	t.Helper()
	tpl := &x509.Certificate{SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: "test"}, NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour)}
	der, err := x509.CreateCertificate(rand.Reader, tpl, tpl, pub, priv)
	if err != nil {
		t.Fatal(err)
	}
	return pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})
}

var testKey, _ = rsa.GenerateKey(rand.Reader, 2048)

func sign(t *testing.T, key *rsa.PrivateKey, b []byte) []byte {
	t.Helper()
	h := sha256.Sum256(b)
	sig, err := rsa.SignPKCS1v15(rand.Reader, key, crypto.SHA256, h[:])
	if err != nil {
		t.Fatal(err)
	}
	return sig
}

// github is a fake of the GitHub API and of the release downloads.
type github struct {
	srv      *httptest.Server
	files    map[string][]byte
	tag      string
	draft    bool
	pre      bool
	status   int
	cut      string // asset whose download breaks halfway
	redirect string // asset redirected to this address
	asked    []string
}

func sums(tag string, program []byte) []byte {
	return []byte(fmt.Sprintf("# sale-pranzo %s\n%x  %s\n%x *simulatore-sale.apk\n", tag, sha256.Sum256(program), asset, sha256.Sum256(nil)))
}

func newGithub(t *testing.T) *github {
	t.Helper()
	g := &github{tag: "v3.1.0", status: http.StatusOK, files: map[string][]byte{}}
	g.files[asset] = []byte("INSTALLER")
	g.files[sumsName] = sums(g.tag, g.files[asset])
	g.files[sigName] = sign(t, testKey, g.files[sumsName])
	g.srv = httptest.NewServer(http.HandlerFunc(g.serve))
	t.Cleanup(g.srv.Close)
	return g
}

func (g *github) serve(w http.ResponseWriter, r *http.Request) {
	name := strings.TrimPrefix(r.URL.Path, "/dl/")
	g.asked = append(g.asked, name)
	if r.URL.Path == "/latest" {
		w.WriteHeader(g.status)
		var assets []map[string]string
		for n := range g.files {
			assets = append(assets, map[string]string{"name": n, "browser_download_url": g.srv.URL + "/dl/" + n})
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"tag_name": g.tag, "draft": g.draft, "prerelease": g.pre, "assets": assets})
		return
	}
	b, ok := g.files[name]
	switch {
	case g.redirect != "" && name == asset:
		http.Redirect(w, r, g.redirect, http.StatusFound)
	case !ok:
		http.NotFound(w, r)
	case g.cut == name:
		w.Header().Set("Content-Length", strconv.Itoa(len(b)+10))
		_, _ = w.Write(b)
	default:
		_, _ = w.Write(b)
	}
}

func (g *github) client(t *testing.T) *Client {
	return &Client{API: g.srv.URL + "/latest", HTTP: g.srv.Client(), Cert: certFor(t, &testKey.PublicKey, testKey)}
}

func fetch(t *testing.T, c *Client) (string, string, error) {
	t.Helper()
	rel, err := c.Latest(context.Background())
	if err != nil {
		return "", "", err
	}
	dir := t.TempDir()
	p, err := c.Download(context.Background(), rel, "amd64", dir)
	if err != nil {
		if left, _ := os.ReadDir(dir); len(left) != 0 {
			t.Errorf("a refused download must leave nothing behind: %v", left)
		}
	}
	return p, dir, err
}

func TestDownloadsASignedRelease(t *testing.T) {
	g := newGithub(t)
	c := g.client(t)
	rel, err := c.Latest(context.Background())
	if err != nil || rel.Tag != "v3.1.0" || rel.Version != (Version{3, 1, 0}) {
		t.Fatalf("%+v %v", rel, err)
	}
	p, dir, err := fetch(t, c)
	if err != nil {
		t.Fatal(err)
	}
	if p != filepath.Join(dir, asset) {
		t.Fatalf("path %s", p)
	}
	b, _ := os.ReadFile(p)
	st, _ := os.Stat(p)
	if string(b) != "INSTALLER" || st.Mode().Perm() != 0o755 {
		t.Fatalf("%q %v", b, st.Mode())
	}
}

func TestDownloadRefuses(t *testing.T) {
	other, _ := rsa.GenerateKey(rand.Reader, 2048)
	cases := map[string]struct {
		breakIt func(t *testing.T, g *github)
		want    string
	}{
		"signature of another key": {func(t *testing.T, g *github) { g.files[sigName] = sign(t, other, g.files[sumsName]) }, "signature"},
		"altered sums":             {func(_ *testing.T, g *github) { g.files[sumsName] = append(g.files[sumsName], '\n') }, "signature"},
		"old release passed as new": {func(t *testing.T, g *github) {
			g.files[sumsName] = sums("v3.0.0", g.files[asset])
			g.files[sigName] = sign(t, testKey, g.files[sumsName])
		}, "first line"},
		"wrong hash": {func(_ *testing.T, g *github) { g.files[asset] = []byte("EVIL") }, "checksum"},
		"installer unlisted": {func(t *testing.T, g *github) {
			g.files[sumsName] = []byte("# sale-pranzo v3.1.0\n")
			g.files[sigName] = sign(t, testKey, g.files[sumsName])
		}, "not listed"},
		"missing sums":      {func(_ *testing.T, g *github) { delete(g.files, sumsName) }, "no SHA256SUMS"},
		"missing signature": {func(_ *testing.T, g *github) { delete(g.files, sigName) }, "no SHA256SUMS.sig"},
		"missing installer": {func(_ *testing.T, g *github) { delete(g.files, asset) }, "no " + asset},
		"interrupted":       {func(_ *testing.T, g *github) { g.cut = asset }, "unexpected EOF"},
		"interrupted sums":  {func(_ *testing.T, g *github) { g.cut = sumsName }, "unexpected EOF"},
		"interrupted sig":   {func(_ *testing.T, g *github) { g.cut = sigName }, "unexpected EOF"},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			g := newGithub(t)
			tc.breakIt(t, g)
			_, _, err := fetch(t, g.client(t))
			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("got %v, want %q", err, tc.want)
			}
		})
	}
}

func TestBadSignatureNeverFetchesTheInstaller(t *testing.T) {
	g := newGithub(t)
	g.files[sigName] = []byte("nonsense")
	if _, _, err := fetch(t, g.client(t)); err == nil {
		t.Fatal("expected an error")
	}
	for _, a := range g.asked {
		if a == asset {
			t.Fatal("the installer must not be downloaded")
		}
	}
}

func TestDownloadLimit(t *testing.T) {
	saved := MaxAsset
	MaxAsset = 4
	defer func() { MaxAsset = saved }()
	g := newGithub(t)
	if _, _, err := fetch(t, g.client(t)); err == nil || !strings.Contains(err.Error(), "too large") {
		t.Fatalf("got %v", err)
	}
}

func TestSumsLimit(t *testing.T) {
	g := newGithub(t)
	g.files[sumsName] = make([]byte, maxSums+1)
	if _, _, err := fetch(t, g.client(t)); err == nil || !strings.Contains(err.Error(), "too large") {
		t.Fatalf("got %v", err)
	}
}

func TestLatestRefuses(t *testing.T) {
	cases := map[string]func(g *github){
		"403":        func(g *github) { g.status = http.StatusForbidden },
		"404":        func(g *github) { g.status = http.StatusNotFound },
		"draft":      func(g *github) { g.draft = true },
		"prerelease": func(g *github) { g.pre = true },
		"bad tag":    func(g *github) { g.tag = "nightly" },
	}
	for name, breakIt := range cases {
		t.Run(name, func(t *testing.T) {
			g := newGithub(t)
			breakIt(g)
			if _, err := g.client(t).Latest(context.Background()); err == nil {
				t.Fatal("expected an error")
			}
		})
	}
}

func TestLatestErrors(t *testing.T) {
	g := newGithub(t)
	c := g.client(t)
	c.API = "::bad"
	if _, err := c.Latest(context.Background()); err == nil {
		t.Fatal("bad address")
	}
	c.API = "http://127.0.0.1:1/latest"
	if _, err := c.Latest(context.Background()); err == nil {
		t.Fatal("unreachable")
	}
	junk := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte("<html>")) }))
	defer junk.Close()
	c.API = junk.URL
	c.HTTP = nil // the default client
	if _, err := c.Latest(context.Background()); err == nil {
		t.Fatal("not JSON")
	}
}

func TestOnlyHTTPSUnlessTheAPIItselfIsHTTP(t *testing.T) {
	var body string
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/redirect" {
			http.Redirect(w, r, "http://example.invalid/x", http.StatusFound)
			return
		}
		_, _ = w.Write([]byte(body))
	}))
	defer srv.Close()
	c := &Client{API: srv.URL, HTTP: srv.Client(), Cert: certFor(t, &testKey.PublicKey, testKey)}
	// An asset served in clear text is refused.
	body = `{"tag_name":"v3.1.0","assets":[{"name":"SHA256SUMS","browser_download_url":"http://example.invalid/s"},{"name":"SHA256SUMS.sig","browser_download_url":"http://example.invalid/g"},{"name":"sale-pranzo-installer-linux-amd64","browser_download_url":"http://example.invalid/i"}]}`
	if _, _, err := fetch(t, c); err == nil || !strings.Contains(err.Error(), "https") {
		t.Fatalf("plain asset: %v", err)
	}
	// So is a redirect to clear text.
	body = `{"tag_name":"v3.1.0","assets":[{"name":"SHA256SUMS","browser_download_url":"` + srv.URL + `/redirect"}]}`
	body = strings.Replace(body, "]}", `,{"name":"SHA256SUMS.sig","browser_download_url":"`+srv.URL+`/g"},{"name":"sale-pranzo-installer-linux-amd64","browser_download_url":"`+srv.URL+`/i"}]}`, 1)
	if _, _, err := fetch(t, c); err == nil || !strings.Contains(err.Error(), "https") {
		t.Fatalf("redirect: %v", err)
	}
}

func TestRedirectLoopStops(t *testing.T) {
	g := newGithub(t)
	g.redirect = g.srv.URL + "/dl/" + asset
	if _, _, err := fetch(t, g.client(t)); err == nil || !strings.Contains(err.Error(), "redirects") {
		t.Fatalf("got %v", err)
	}
}

func TestDownloadIntoAMissingFolder(t *testing.T) {
	g := newGithub(t)
	c := g.client(t)
	rel, _ := c.Latest(context.Background())
	if _, err := c.Download(context.Background(), rel, "amd64", filepath.Join(t.TempDir(), "no")); err == nil {
		t.Fatal("expected an error")
	}
	dir := t.TempDir()
	if err := os.MkdirAll(filepath.Join(dir, asset, "x"), 0o755); err != nil {
		t.Fatal(err)
	}
	if _, err := c.Download(context.Background(), rel, "amd64", dir); err == nil {
		t.Fatal("target taken by a folder")
	}
}

func TestVerifyNeedsAnRSACertificate(t *testing.T) {
	ec, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	for name, cert := range map[string][]byte{
		"not PEM":    []byte("hello"),
		"not a cert": pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: []byte("x")}),
		"ECDSA":      certFor(t, &ec.PublicKey, ec),
	} {
		if err := Verify(cert, []byte("a"), []byte("b")); err == nil {
			t.Errorf("%s: expected an error", name)
		}
	}
}

func TestEmbeddedCertificateIsTheRestaurantKey(t *testing.T) {
	block, _ := pem.Decode(EmbeddedCert)
	if block == nil {
		t.Fatal("no certificate")
	}
	c, err := x509.ParseCertificate(block.Bytes)
	if err != nil {
		t.Fatal(err)
	}
	// Same fingerprint the APK signature is checked against.
	want, err := os.ReadFile("../../../android/release-cert.sha256")
	if err != nil {
		t.Fatal(err)
	}
	got := fmt.Sprintf("%x", sha256.Sum256(c.Raw))
	if clean := strings.ToLower(strings.ReplaceAll(strings.TrimSpace(string(want)), ":", "")); clean != got {
		t.Fatalf("fingerprint %s, want %s", got, clean)
	}
}
