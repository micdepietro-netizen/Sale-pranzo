package tailscale

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// fake records the commands and answers them from a script.
type fake struct {
	calls   []string
	out     map[string]string
	fail    map[string]error
	streams map[string][]string
}

func (f *fake) Run(_ context.Context, name string, args ...string) ([]byte, error) {
	c := strings.Join(append([]string{name}, args...), " ")
	f.calls = append(f.calls, c)
	return []byte(f.out[c]), f.fail[c]
}

func (f *fake) Stream(_ context.Context, onLine func(string), name string, args ...string) error {
	c := strings.Join(append([]string{name}, args...), " ")
	f.calls = append(f.calls, c)
	for _, l := range f.streams[c] {
		onLine(l)
	}
	return f.fail[c]
}

var ctx = context.Background()

func getFrom(files map[string]string) Get {
	return func(_ context.Context, url string) ([]byte, error) {
		if b, ok := files[url]; ok {
			return []byte(b), nil
		}
		return nil, errors.New("404 " + url)
	}
}

func TestAddRepoWritesKeyAndSources(t *testing.T) {
	root := t.TempDir()
	get := getFrom(map[string]string{
		RepoBase + "trixie.noarmor.gpg":            "KEY",
		RepoBase + "trixie.tailscale-keyring.list": "deb [signed-by=/usr/share/keyrings/tailscale-archive-keyring.gpg] https://pkgs.tailscale.com/stable/debian trixie main\n",
	})
	if err := AddRepo(ctx, get, root, "trixie"); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(filepath.Join(root, keyringPath)); string(b) != "KEY" {
		t.Fatalf("keyring: %q", b)
	}
	if b, _ := os.ReadFile(filepath.Join(root, sourcesPath)); !strings.Contains(string(b), "trixie main") {
		t.Fatalf("sources: %q", b)
	}
}

func TestAddRepoErrors(t *testing.T) {
	root := t.TempDir()
	if err := AddRepo(ctx, getFrom(nil), root, "trixie"); err == nil {
		t.Fatal("missing key must fail")
	}
	onlyKey := getFrom(map[string]string{RepoBase + "x.noarmor.gpg": "KEY"})
	if err := AddRepo(ctx, onlyKey, root, "x"); err == nil {
		t.Fatal("missing list must fail")
	}
	badList := getFrom(map[string]string{RepoBase + "x.noarmor.gpg": "KEY", RepoBase + "x.tailscale-keyring.list": "<html>"})
	if err := AddRepo(ctx, badList, root, "x"); err == nil {
		t.Fatal("a list that is not the Tailscale repository must fail")
	}
	file := filepath.Join(t.TempDir(), "f")
	_ = os.WriteFile(file, nil, 0o644)
	good := getFrom(map[string]string{RepoBase + "x.noarmor.gpg": "K", RepoBase + "x.tailscale-keyring.list": "pkgs.tailscale.com"})
	if err := AddRepo(ctx, good, file, "x"); err == nil {
		t.Fatal("an unwritable root must fail")
	}
}

func TestInstallAndStart(t *testing.T) {
	f := &fake{}
	if err := Install(ctx, f); err != nil {
		t.Fatal(err)
	}
	if err := Start(ctx, f); err != nil {
		t.Fatal(err)
	}
	want := "apt-get update|apt-get install -y tailscale|systemctl enable tailscaled|systemctl restart tailscaled"
	if got := strings.Join(f.calls, "|"); got != want {
		t.Fatalf("calls:\n%s\nwant:\n%s", got, want)
	}
}

func TestInstallAndStartStopOnError(t *testing.T) {
	boom := errors.New("boom")
	if err := Install(ctx, &fake{fail: map[string]error{"apt-get update": boom}}); !errors.Is(err, boom) {
		t.Fatalf("install: %v", err)
	}
	if err := Start(ctx, &fake{fail: map[string]error{"systemctl enable tailscaled": boom}}); !errors.Is(err, boom) {
		t.Fatalf("start: %v", err)
	}
}

func TestUseUserspace(t *testing.T) {
	root := t.TempDir()
	if err := UseUserspace(root); err != nil {
		t.Fatal(err)
	}
	b, _ := os.ReadFile(filepath.Join(root, defaultsPath))
	if !strings.Contains(string(b), `FLAGS="--tun=userspace-networking"`) {
		t.Fatalf("got %q", b)
	}
}

func TestLoggedIn(t *testing.T) {
	running := &fake{out: map[string]string{"tailscale status --json": `{"BackendState":"Running"}`}}
	needsLogin := &fake{out: map[string]string{"tailscale status --json": `{"BackendState":"NeedsLogin"}`}}
	broken := &fake{fail: map[string]error{"tailscale status --json": errors.New("x")}}
	if !LoggedIn(ctx, running) || LoggedIn(ctx, needsLogin) || LoggedIn(ctx, broken) {
		t.Fatal("LoggedIn")
	}
}

func TestUpShowsTheLoginLinkOnce(t *testing.T) {
	cmd := "tailscale up --hostname=sale-pranzo --accept-dns=false"
	f := &fake{streams: map[string][]string{cmd: {
		"", "To authenticate, visit:", "", "\thttps://login.tailscale.com/a/abc123", "", "https://login.tailscale.com/a/abc123", "Success.",
	}}}
	var urls []string
	if err := Up(ctx, f, func(u string) { urls = append(urls, u) }); err != nil {
		t.Fatal(err)
	}
	if len(urls) != 1 || urls[0] != "https://login.tailscale.com/a/abc123" {
		t.Fatalf("urls: %v", urls)
	}
}

func TestLoginURL(t *testing.T) {
	if LoginURL("nothing here") != "" || LoginURL("go to https://login.tailscale.com/a/x1 now") != "https://login.tailscale.com/a/x1" {
		t.Fatal("LoginURL")
	}
}

func TestIP(t *testing.T) {
	f := &fake{out: map[string]string{"tailscale ip -4": "100.101.102.103\n"}}
	if ip, err := IP(ctx, f); err != nil || ip != "100.101.102.103" {
		t.Fatalf("got %q %v", ip, err)
	}
	if _, err := IP(ctx, &fake{out: map[string]string{"tailscale ip -4": "fd7a::1\n"}}); !errors.Is(err, ErrNoIP) {
		t.Fatalf("no v4: %v", err)
	}
	if _, err := IP(ctx, &fake{fail: map[string]error{"tailscale ip -4": errors.New("x")}}); err == nil {
		t.Fatal("command error must be returned")
	}
}

func TestHTTPGet(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/ok" {
			_, _ = w.Write([]byte("body"))
			return
		}
		http.NotFound(w, r)
	}))
	defer srv.Close()
	if b, err := HTTPGet(ctx, srv.URL+"/ok"); err != nil || string(b) != "body" {
		t.Fatalf("ok: %q %v", b, err)
	}
	if _, err := HTTPGet(ctx, srv.URL+"/missing"); err == nil {
		t.Fatal("404 must be an error")
	}
	if _, err := HTTPGet(ctx, "http://127.0.0.1:1/"); err == nil {
		t.Fatal("connection error must be returned")
	}
	if _, err := HTTPGet(ctx, "::bad url"); err == nil {
		t.Fatal("bad url must be an error")
	}
}
