package main

import (
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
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
	srv.Handler.ServeHTTP(rec, httptest.NewRequest("GET", "/api/ping", nil))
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
