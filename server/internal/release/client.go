package release

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// DefaultAPI is where the latest release of the public repository is described.
const DefaultAPI = "https://api.github.com/repos/micdepietro-netizen/Sale-pranzo/releases/latest"

const (
	sumsName = "SHA256SUMS"
	sigName  = sumsName + ".sig"

	maxSums  = 64 << 10
	maxReply = 4 << 20

	// Time limits of the network calls.
	apiTimeout   = 30 * time.Second
	smallTimeout = 30 * time.Second
	assetTimeout = 10 * time.Minute
)

// MaxAsset is the largest installer accepted.
var MaxAsset int64 = 100 << 20

// Client reads releases from GitHub.
type Client struct {
	API  string       // address of the "latest release" call
	HTTP *http.Client // nil means http.DefaultClient
	Cert []byte       // certificate the checksums must be signed with, PEM
}

// Release is a published, stable release.
type Release struct {
	Tag     string
	Version Version
	assets  map[string]string // name -> download address
}

// Latest returns the latest stable release.
func (c *Client) Latest(ctx context.Context) (Release, error) {
	ctx, cancel := context.WithTimeout(ctx, apiTimeout)
	defer cancel()
	var b strings.Builder
	if err := c.get(ctx, c.API, &b, maxReply); err != nil {
		return Release{}, err
	}
	var in struct {
		Tag        string `json:"tag_name"`
		Draft      bool   `json:"draft"`
		Prerelease bool   `json:"prerelease"`
		Assets     []struct {
			Name string `json:"name"`
			URL  string `json:"browser_download_url"`
		} `json:"assets"`
	}
	if err := json.Unmarshal([]byte(b.String()), &in); err != nil {
		return Release{}, fmt.Errorf("latest release: %w", err)
	}
	if in.Draft || in.Prerelease {
		return Release{}, fmt.Errorf("release %s is a draft or a prerelease", in.Tag)
	}
	v, err := ParseVersion(in.Tag)
	if err != nil {
		return Release{}, err
	}
	rel := Release{Tag: in.Tag, Version: v, assets: map[string]string{}}
	for _, a := range in.Assets {
		rel.assets[a.Name] = a.URL
	}
	return rel, nil
}

// Download saves the installer of the release for arch into dir. It checks, in
// order, the signature of SHA256SUMS, the version written in its first line and
// the checksum of the installer. A refused file is not left in dir.
func (c *Client) Download(ctx context.Context, rel Release, arch, dir string) (string, error) {
	name := "sale-pranzo-installer-linux-" + arch
	for _, a := range []string{sumsName, sigName, name} {
		if rel.assets[a] == "" {
			return "", fmt.Errorf("release %s has no %s", rel.Tag, a)
		}
	}
	small := func(asset string) ([]byte, error) {
		ctx, cancel := context.WithTimeout(ctx, smallTimeout)
		defer cancel()
		var b strings.Builder
		err := c.get(ctx, rel.assets[asset], &b, maxSums)
		return []byte(b.String()), err
	}
	sums, err := small(sumsName)
	if err != nil {
		return "", err
	}
	sig, err := small(sigName)
	if err != nil {
		return "", err
	}
	if err := Verify(c.Cert, sums, sig); err != nil {
		return "", err
	}
	want, err := checksum(string(sums), rel.Tag, name)
	if err != nil {
		return "", err
	}

	f, err := os.CreateTemp(dir, name+".*")
	if err != nil {
		return "", err
	}
	defer func() {
		_ = f.Close()
		_ = os.Remove(f.Name()) // nothing left to remove after the rename
	}()
	ctx, cancel := context.WithTimeout(ctx, assetTimeout)
	defer cancel()
	h := sha256.New()
	if err := c.get(ctx, rel.assets[name], io.MultiWriter(f, h), MaxAsset); err != nil {
		return "", err
	}
	if got := hex.EncodeToString(h.Sum(nil)); got != want {
		return "", fmt.Errorf("%s: wrong checksum", name)
	}
	if err := f.Chmod(0o755); err != nil {
		return "", err
	}
	if err := f.Close(); err != nil {
		return "", err
	}
	path := filepath.Join(dir, name)
	return path, os.Rename(f.Name(), path)
}

// checksum finds the checksum of name in a SHA256SUMS whose first line states
// the version tag, so an old signed release cannot pass for a new one.
func checksum(sums, tag, name string) (string, error) {
	lines := strings.Split(sums, "\n")
	if lines[0] != "# sale-pranzo "+tag {
		return "", fmt.Errorf("%s: the first line does not say %s", sumsName, tag)
	}
	for _, l := range lines[1:] {
		f := strings.Fields(l)
		if len(f) == 2 && strings.TrimPrefix(f[1], "*") == name {
			return f[0], nil
		}
	}
	return "", fmt.Errorf("%s: %s is not listed", sumsName, name)
}

// get copies the answer of address into w, up to limit bytes.
func (c *Client) get(ctx context.Context, address string, w io.Writer, limit int64) error {
	if err := c.allowed(address); err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", "sale-pranzo-updater")
	client := http.Client{}
	if c.HTTP != nil {
		client = *c.HTTP
	}
	client.CheckRedirect = func(r *http.Request, via []*http.Request) error {
		if len(via) >= 10 {
			return errors.New("too many redirects")
		}
		return c.allowed(r.URL.String())
	}
	res, err := client.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = res.Body.Close() }()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("%s: %s", address, res.Status)
	}
	n, err := io.Copy(w, io.LimitReader(res.Body, limit+1))
	if err != nil {
		return fmt.Errorf("%s: %w", address, err)
	}
	if n > limit {
		return fmt.Errorf("%s: too large", address)
	}
	return nil
}

// allowed accepts only https addresses. Plain http is accepted only when the
// API address itself is http, which happens only in tests: the published
// program has an https API that cannot be changed at run time.
func (c *Client) allowed(address string) error {
	u, err := url.Parse(address)
	if err != nil {
		return err
	}
	if u.Scheme == "https" || (u.Scheme == "http" && strings.HasPrefix(c.API, "http://")) {
		return nil
	}
	return fmt.Errorf("%s: only https is allowed", address)
}
