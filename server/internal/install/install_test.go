package install

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/prompt"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/service"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/tailscale"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/ui"
)

const osRelease = "ID=debian\nVERSION_ID=13\nVERSION_CODENAME=trixie\nPRETTY_NAME=\"Debian GNU/Linux 13 (trixie)\"\n"

const upCmd = "tailscale up --hostname=sale-pranzo --accept-dns=false"

// system is a scripted fake of everything the installer talks to.
type system struct {
	calls    []string
	out      map[string]string
	fail     map[string]error
	loggedIn bool
}

func (s *system) Run(_ context.Context, name string, args ...string) ([]byte, error) {
	c := strings.Join(append([]string{name}, args...), " ")
	s.calls = append(s.calls, c)
	if c == "tailscale status --json" {
		if s.loggedIn {
			return []byte(`{"BackendState":"Running"}`), nil
		}
		return []byte(`{"BackendState":"NeedsLogin"}`), nil
	}
	return []byte(s.out[c]), s.fail[c]
}

func (s *system) Stream(_ context.Context, onLine func(string), name string, args ...string) error {
	c := strings.Join(append([]string{name}, args...), " ")
	s.calls = append(s.calls, c)
	if c == upCmd {
		onLine("To authenticate, visit:")
		onLine("\thttps://login.tailscale.com/a/test123")
	}
	return s.fail[c]
}

func (s *system) ran(c string) bool {
	for _, x := range s.calls {
		if x == c {
			return true
		}
	}
	return false
}

type harness struct {
	deps Deps
	sys  *system
	out  *bytes.Buffer
	root string
	ping []string
}

func newHarness(t *testing.T, answers string) *harness {
	t.Helper()
	h := &harness{
		sys:  &system{out: map[string]string{"tailscale ip -4": "100.70.1.2\n"}, fail: map[string]error{}},
		out:  &bytes.Buffer{},
		root: t.TempDir(),
	}
	tun := fstest.MapFS{
		"etc/os-release": {Data: []byte(osRelease)},
		"dev/net/tun":    {Mode: fs.ModeDevice | fs.ModeCharDevice},
	}
	h.deps = Deps{
		UI:   ui.New(h.out, false, false),
		Run:  h.sys,
		Root: h.root,
		FS:   tun,
		In:   bufio.NewReader(strings.NewReader(answers)),
		Out:  h.out,
		Echo: prompt.NoEcho{},
		Get: func(_ context.Context, url string) ([]byte, error) {
			if strings.HasSuffix(url, ".gpg") {
				return []byte("KEY"), nil
			}
			return []byte("deb https://pkgs.tailscale.com/stable/debian trixie main\n"), nil
		},
		Ping:    func(_ context.Context, url string) error { h.ping = append(h.ping, url); return nil },
		Server:  func() ([]byte, error) { return []byte("SERVER"), nil },
		Self:    func() ([]byte, error) { return []byte("INSTALLER"), nil },
		Euid:    0,
		Arch:    "amd64",
		Version: "1.0.0",
	}
	return h
}

func (h *harness) run(t *testing.T) error {
	t.Helper()
	return Run(context.Background(), h.deps)
}

func (h *harness) has(t *testing.T, want ...string) {
	t.Helper()
	for _, w := range want {
		if !strings.Contains(h.out.String(), w) {
			t.Errorf("output misses %q:\n%s", w, h.out.String())
		}
	}
}

func TestFullInstall(t *testing.T) {
	h := newHarness(t, "123456\n123456\n")
	if err := h.run(t); err != nil {
		t.Fatalf("%v\n%s", err, h.out.String())
	}
	h.has(t,
		"1/5  Controlli", "2/5  Codice di accesso", "3/5  Tailscale", "4/5  Server", "5/5  Pronto",
		"● Utente root", "Debian GNU/Linux 13 (trixie) · amd64", "/dev/net/tun · presente",
		"Login Tailscale", "https://login.tailscale.com/a/test123", "Indirizzo Tailscale · 100.70.1.2",
		"Indirizzo: http://100.70.1.2", "IP 100.70.1.2",
	)
	if pin, _ := service.CurrentPin(h.root); pin != "123456" {
		t.Fatalf("pin %q", pin)
	}
	if b, _ := os.ReadFile(filepath.Join(h.root, service.BinaryPath)); string(b) != "SERVER" {
		t.Fatalf("binary %q", b)
	}
	for _, c := range []string{"apt-get install -y ca-certificates", "apt-get install -y tailscale", "systemctl restart tailscaled", upCmd, "systemctl restart sale-pranzo"} {
		if !h.sys.ran(c) {
			t.Errorf("did not run %q", c)
		}
	}
	if _, err := os.Stat(filepath.Join(h.root, "etc/default/tailscaled")); !os.IsNotExist(err) {
		t.Error("userspace mode must not be configured when /dev/net/tun exists")
	}
	if len(h.ping) != 1 || h.ping[0] != LocalPing {
		t.Errorf("ping: %v", h.ping)
	}
}

func TestStopsWhenNotRoot(t *testing.T) {
	h := newHarness(t, "")
	h.deps.Euid = 1000
	err := h.run(t)
	if !errors.Is(err, ErrStopped) {
		t.Fatalf("got %v", err)
	}
	h.has(t, "serve root", "Installazione interrotta: Controlli")
	if len(h.sys.calls) != 0 {
		t.Fatalf("no command may run: %v", h.sys.calls)
	}
}

func TestStopsWhenNotDebian(t *testing.T) {
	h := newHarness(t, "")
	h.deps.FS = fstest.MapFS{"etc/os-release": {Data: []byte("ID=ubuntu\nVERSION_CODENAME=noble\nPRETTY_NAME=Ubuntu\n")}}
	if err := h.run(t); err == nil || !strings.Contains(err.Error(), "Ubuntu") {
		t.Fatalf("got %v", err)
	}
	h.deps.FS = fstest.MapFS{}
	if err := h.run(t); err == nil {
		t.Fatal("missing os-release must stop")
	}
}

func TestStopsWhenServerIsMissing(t *testing.T) {
	h := newHarness(t, "")
	h.deps.Server = func() ([]byte, error) { return nil, errors.New("mancante") }
	if err := h.run(t); err == nil {
		t.Fatal("expected an error")
	}
	h.has(t, "Server incluso nell'installer · mancante")
}

func TestWithoutTunUsesUserspace(t *testing.T) {
	h := newHarness(t, "123456\n123456\n")
	h.deps.FS = fstest.MapFS{"etc/os-release": {Data: []byte(osRelease)}}
	if err := h.run(t); err != nil {
		t.Fatal(err)
	}
	h.has(t, "assente: Tailscale in modalità userspace", "lxc.cgroup2.devices.allow: c 10:200 rwm", "Modalità userspace")
	b, _ := os.ReadFile(filepath.Join(h.root, "etc/default/tailscaled"))
	if !strings.Contains(string(b), "userspace-networking") {
		t.Fatalf("tailscaled defaults: %q", b)
	}
}

func TestPinFromEnvironment(t *testing.T) {
	h := newHarness(t, "")
	h.deps.PinEnv = "246810"
	if err := h.run(t); err != nil {
		t.Fatal(err)
	}
	if pin, _ := service.CurrentPin(h.root); pin != "246810" {
		t.Fatalf("pin %q", pin)
	}
	h = newHarness(t, "")
	h.deps.PinEnv = "12"
	if err := h.run(t); err == nil {
		t.Fatal("a bad pin in the environment must stop")
	}
}

func TestKeepsOrReplacesExistingPin(t *testing.T) {
	h := newHarness(t, "\n")
	if err := service.Files(h.root, []byte("OLD"), "111111"); err != nil {
		t.Fatal(err)
	}
	if err := h.run(t); err != nil {
		t.Fatal(err)
	}
	if pin, _ := service.CurrentPin(h.root); pin != "111111" {
		t.Fatalf("keep: pin %q", pin)
	}
	h.has(t, "Codice di accesso · quello attuale")

	h2 := newHarness(t, "n\n222222\n222222\n")
	h2.root = h.root
	h2.deps.Root = h.root
	if err := h2.run(t); err != nil {
		t.Fatal(err)
	}
	if pin, _ := service.CurrentPin(h.root); pin != "222222" {
		t.Fatalf("replace: pin %q", pin)
	}
}

func TestPinNotEntered(t *testing.T) {
	h := newHarness(t, "")
	if err := h.run(t); err == nil {
		t.Fatal("end of input must stop")
	}
	h.has(t, "Installazione interrotta: Codice di accesso")
}

func TestAlreadyLoggedInSkipsTheLink(t *testing.T) {
	h := newHarness(t, "123456\n123456\n")
	h.sys.loggedIn = true
	if err := h.run(t); err != nil {
		t.Fatal(err)
	}
	h.has(t, "Login Tailscale · già collegato")
	if h.sys.ran(upCmd) || strings.Contains(h.out.String(), "login.tailscale.com") {
		t.Fatal("must not ask to log in again")
	}
}

func TestTailscaleFailuresStopTheInstall(t *testing.T) {
	boom := errors.New("boom")
	for _, c := range []string{"apt-get update", "apt-get install -y ca-certificates", "apt-get install -y tailscale", "systemctl enable tailscaled", upCmd, "tailscale ip -4"} {
		h := newHarness(t, "123456\n123456\n")
		h.sys.fail[c] = boom
		if err := h.run(t); !errors.Is(err, boom) {
			t.Errorf("%s: got %v", c, err)
		}
		h.has(t, "Installazione interrotta: Tailscale")
	}
}

func TestRepoAndUserspaceFailures(t *testing.T) {
	h := newHarness(t, "123456\n123456\n")
	h.deps.Get = func(context.Context, string) ([]byte, error) { return nil, errors.New("offline") }
	if err := h.run(t); err == nil || !strings.Contains(err.Error(), "offline") {
		t.Fatalf("repo: %v", err)
	}

	h = newHarness(t, "123456\n123456\n")
	h.deps.FS = fstest.MapFS{"etc/os-release": {Data: []byte(osRelease)}}
	if err := os.MkdirAll(filepath.Join(h.root, "etc/default/tailscaled", "x"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := h.run(t); err == nil {
		t.Fatal("userspace: expected an error")
	}
}

func TestServerPhaseFailures(t *testing.T) {
	h := newHarness(t, "123456\n123456\n")
	if err := os.MkdirAll(filepath.Join(h.root, service.BinaryPath, "x"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := h.run(t); err == nil {
		t.Fatal("files: expected an error")
	}

	h = newHarness(t, "123456\n123456\n")
	h.sys.fail["systemctl enable sale-pranzo"] = errors.New("no systemd")
	if err := h.run(t); err == nil {
		t.Fatal("enable: expected an error")
	}

	h = newHarness(t, "123456\n123456\n")
	h.deps.Ping = func(context.Context, string) error { return errors.New("refused") }
	if err := h.run(t); err == nil {
		t.Fatal("ping: expected an error")
	}
	h.has(t, "Risposta del server · non risponde", "journalctl -u sale-pranzo")
}

func TestTailscaleGetIsUsedForTheRightCodename(t *testing.T) {
	h := newHarness(t, "123456\n123456\n")
	var urls []string
	inner := h.deps.Get
	h.deps.Get = func(ctx context.Context, url string) ([]byte, error) {
		urls = append(urls, url)
		return inner(ctx, url)
	}
	if err := h.run(t); err != nil {
		t.Fatal(err)
	}
	if len(urls) != 2 || urls[0] != tailscale.RepoBase+"trixie.noarmor.gpg" {
		t.Fatalf("urls: %v", urls)
	}
}

func TestHTTPPing(t *testing.T) {
	calls := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		calls++
		if calls < 2 {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer srv.Close()
	if err := HTTPPing(context.Background(), srv.URL); err != nil || calls != 2 {
		t.Fatalf("got %v after %d calls", err, calls)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if err := HTTPPing(ctx, "http://127.0.0.1:1/"); !errors.Is(err, context.Canceled) {
		t.Fatalf("cancelled: %v", err)
	}
	if err := HTTPPing(context.Background(), "::bad"); err == nil {
		t.Fatal("bad url must be an error")
	}
}
