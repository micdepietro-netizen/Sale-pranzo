package main

import (
	"context"
	"encoding/base64"
	"errors"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/prompt"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/service"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/release"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/update"
)

func TestIsTerminal(t *testing.T) {
	f, err := os.Create(filepath.Join(t.TempDir(), "f"))
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = f.Close() }()
	if isTerminal(f) {
		t.Fatal("a regular file is not a terminal")
	}
	_ = f.Close()
	if isTerminal(f) {
		t.Fatal("a closed file is not a terminal")
	}
}

func TestEchoForNonTerminalDoesNothing(t *testing.T) {
	f, _ := os.Create(filepath.Join(t.TempDir(), "f"))
	defer func() { _ = f.Close() }()
	if _, ok := echoFor(f).(prompt.NoEcho); !ok {
		t.Fatal("non-terminal input must not use stty")
	}
	// stty on a non-terminal fails quietly.
	e := sttyEcho{tty: f}
	e.Off()
	e.On()
}

func TestDepsUseTheRealSystem(t *testing.T) {
	env := map[string]string{"SALE_PRANZO_PIN": "123456"}
	d := deps(os.Stdin, io.Discard, false, func(k string) string { return env[k] })
	if d.Root != "/" || d.Arch != runtime.GOARCH || d.PinEnv != "123456" || d.Version != version {
		t.Fatalf("deps: %+v", d)
	}
	if d.UI == nil || d.Run == nil || d.FS == nil || d.Get == nil || d.Ping == nil || d.Server == nil || d.Self == nil || d.In == nil || d.Echo == nil {
		t.Fatal("every dependency must be set")
	}
}

func TestSelfIsTheRunningProgram(t *testing.T) {
	b, err := self()
	if err != nil || len(b) == 0 {
		t.Fatalf("%d bytes, %v", len(b), err)
	}
}

func TestDispatch(t *testing.T) {
	var got string
	c := commands{
		install: func(context.Context) error { got = "install"; return nil },
		apply:   func(context.Context) error { got = "apply"; return nil },
		update: func(_ context.Context, requested bool) error {
			got = "update"
			if requested {
				got = "update --request"
			}
			return nil
		},
	}
	for _, tc := range []struct{ argv, want string }{
		{"/root/sale-pranzo-installer", "install"},
		{"./installer apply", "apply"},
		{"/usr/local/lib/sale-pranzo/installer update", "update"},
		{"/usr/local/lib/sale-pranzo/installer update --request", "update --request"},
		{"/usr/local/bin/sale-pranzo-update", "update"},
		{"sale-pranzo-update update", "update"},
	} {
		got = ""
		if err := dispatch(context.Background(), strings.Fields(tc.argv), c); err != nil || got != tc.want {
			t.Errorf("%q: %q %v", tc.argv, got, err)
		}
	}
	for _, argv := range []string{"installer updat", "installer update --force", "installer apply now", "installer --help", "sale-pranzo-update now"} {
		got = ""
		err := dispatch(context.Background(), strings.Fields(argv), c)
		if got != "" || err == nil {
			t.Fatalf("%q must not run: %q %v", argv, got, err)
		}
		for _, name := range []string{"update", "update --request", "apply"} {
			if !strings.Contains(err.Error(), name) {
				t.Errorf("%q: the list misses %q: %v", argv, name, err)
			}
		}
	}
}

func TestNewUpdater(t *testing.T) {
	u, err := newUpdater()
	if err != nil {
		t.Fatal(err)
	}
	c := u.Releases.(*release.Client)
	if c.API != release.DefaultAPI || string(c.Cert) != string(release.EmbeddedCert) {
		t.Fatalf("published settings: %s", c.API)
	}
	if u.Root != "/" || u.Arch != runtime.GOARCH || u.Version != version || u.System == nil || u.Health == nil {
		t.Fatalf("%+v", u)
	}

	// The trial build of the CI sets them with -ldflags -X.
	defer func() { releaseAPI, releaseCert = "", "" }()
	releaseAPI, releaseCert = "http://fake/latest", base64.StdEncoding.EncodeToString([]byte("PEM"))
	u, err = newUpdater()
	if err != nil {
		t.Fatal(err)
	}
	c = u.Releases.(*release.Client)
	if c.API != "http://fake/latest" || string(c.Cert) != "PEM" {
		t.Fatalf("%s %q", c.API, c.Cert)
	}
	releaseCert = "not base64!"
	if _, err := newUpdater(); err == nil {
		t.Fatal("a broken certificate must not fall back to another")
	}
}

type offline struct{ asked int }

func (o *offline) Latest(context.Context) (release.Release, error) {
	o.asked++
	return release.Release{}, errors.New("offline")
}

func (o *offline) Download(context.Context, release.Release, string, string) (string, error) {
	return "", errors.New("offline")
}

func TestRunUpdate(t *testing.T) {
	source := &offline{}
	u := &update.Updater{Releases: source, Root: t.TempDir(), Version: "v1.0.0"}

	// Without a request there is nothing to do.
	if err := runUpdate(context.Background(), u, 0, true); err != nil || source.asked != 0 {
		t.Fatalf("%v %d", err, source.asked)
	}
	if err := runUpdate(context.Background(), u, 1000, false); err == nil || !strings.Contains(err.Error(), "root") {
		t.Fatalf("root needed: %v", err)
	}
	if err := runUpdate(context.Background(), u, 1000, true); err == nil || !strings.Contains(err.Error(), "root") {
		t.Fatalf("root needed: %v", err)
	}
	// The timer checks and installs.
	if err := runUpdate(context.Background(), u, 0, false); err == nil {
		t.Fatal("offline")
	}
	p := filepath.Join(u.Root, service.DataDir, update.RequestName)
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p, []byte("install"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := runUpdate(context.Background(), u, 0, true); err == nil || !u.Requested {
		t.Fatalf("%v requested %v", err, u.Requested)
	}
	if _, err := os.Stat(p); !os.IsNotExist(err) {
		t.Fatal("the request is taken before the work starts")
	}
	// A request that cannot be read is an error.
	u.Root = filepath.Join(t.TempDir(), "file")
	if err := os.WriteFile(u.Root, nil, 0o644); err != nil {
		t.Fatal(err)
	}
	if err := runUpdate(context.Background(), u, 0, true); err == nil {
		t.Fatal("expected an error")
	}
}
