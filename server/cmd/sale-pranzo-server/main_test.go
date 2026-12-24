package main

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/web"
)

func env(m map[string]string) func(string) string { return func(k string) string { return m[k] } }

func TestLoadConfigDefaults(t *testing.T) {
	c := loadConfig(env(map[string]string{"PIN": " 123456 "}))
	if c.pin != "123456" || c.addr != ":80" || c.data != "/var/lib/sale-pranzo" {
		t.Fatalf("config: %+v", c)
	}
}

func TestLoadConfigOverrides(t *testing.T) {
	c := loadConfig(env(map[string]string{"PIN": "123456", "ADDR": "127.0.0.1:8080", "DATA": "/tmp/x"}))
	if c.addr != "127.0.0.1:8080" || c.data != "/tmp/x" {
		t.Fatalf("config: %+v", c)
	}
}

func TestNewServerServesTheApp(t *testing.T) {
	srv, err := newServer(config{pin: "123456", addr: ":0", data: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	rec := httptest.NewRecorder()
	srv.http.Handler.ServeHTTP(rec, httptest.NewRequest("GET", "/api/ping", nil))
	if rec.Code != 200 {
		t.Fatalf("ping: %d", rec.Code)
	}
}

func TestNewServerRejectsBadPin(t *testing.T) {
	if _, err := newServer(config{pin: "12", data: t.TempDir()}); err == nil {
		t.Fatal("expected an error for a bad pin")
	}
}

func TestNewServerRejectsUnusableDataFolder(t *testing.T) {
	file := filepath.Join(t.TempDir(), "f")
	if err := os.WriteFile(file, nil, 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := newServer(config{pin: "123456", data: filepath.Join(file, "sub")}); err == nil {
		t.Fatal("expected an error for an unusable data folder")
	}
}

func startRun(t *testing.T, c config) (string, context.CancelFunc, chan error) {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	addrs := make(chan string, 1)
	done := make(chan error, 1)
	go func() { done <- run(ctx, c, func(a string) { addrs <- a }) }()
	select {
	case a := <-addrs:
		return "http://" + a, cancel, done
	case err := <-done:
		cancel()
		t.Fatalf("run ended early: %v", err)
	}
	return "", cancel, done
}

func TestRunWritesTheLastChangesOnShutdown(t *testing.T) {
	data := t.TempDir()
	base, cancel, done := startRun(t, config{pin: "123456", addr: "127.0.0.1:0", data: data})
	// A live channel stays open: shutdown must not wait for it forever.
	events, err := http.Get(base + "/api/events?pin=123456&client=x&format=2")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = events.Body.Close() }()
	req, _ := http.NewRequest("POST", base+"/api/serata", bytes.NewBufferString(`{"name":"31/12","by":"Anna","doc":{"t":{}}}`))
	req.Header.Set("X-Pin", "123456")
	req.Header.Set("X-Format", "2")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	_ = res.Body.Close()
	saved := ShutdownWait
	ShutdownWait = 100 * time.Millisecond
	defer func() { ShutdownWait = saved }()
	cancel()
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("run: %v", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("shutdown hung")
	}
	b, err := os.ReadFile(filepath.Join(data, "serate.json"))
	if err != nil || !strings.Contains(string(b), "31/12") {
		t.Fatalf("not written before exiting: %v %s", err, b)
	}
}

func TestRunReportsConfigAndListenErrors(t *testing.T) {
	if err := run(context.Background(), config{pin: "1", data: t.TempDir()}, func(string) {}); err == nil {
		t.Fatal("expected a config error")
	}
	if err := run(context.Background(), config{pin: "123456", addr: "256.0.0.1:1", data: t.TempDir()}, func(string) {}); err == nil {
		t.Fatal("expected a listen error")
	}
}

func TestRunReportsAFailedFinalWrite(t *testing.T) {
	data := t.TempDir()
	base, cancel, done := startRun(t, config{pin: "123456", addr: "127.0.0.1:0", data: data})
	defer cancel()
	req, _ := http.NewRequest("POST", base+"/api/serata", bytes.NewBufferString(`{"name":"a","doc":{}}`))
	req.Header.Set("X-Pin", "123456")
	req.Header.Set("X-Format", "2")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	_ = res.Body.Close()
	// Without the data folder the pending change cannot be written.
	if err := os.RemoveAll(data); err != nil {
		t.Fatal(err)
	}
	cancel()
	if err := <-done; err == nil {
		t.Fatal("a failed final write must be reported")
	}
}

func TestUpdateFilesOfTheInstalledServer(t *testing.T) {
	got := updateFiles("/var/lib/sale-pranzo")
	want := web.UpdateFiles{
		Request: "/var/lib/sale-pranzo/update-request",
		Status:  "/run/sale-pranzo-update/stato.json",
		Enabled: "/etc/systemd/system/multi-user.target.wants/sale-pranzo-update.path",
	}
	if got != want {
		t.Fatalf("%+v", got)
	}
}
