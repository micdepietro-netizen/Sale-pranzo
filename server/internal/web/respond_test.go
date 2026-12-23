package web

import (
	"net/http"
	"strings"
	"testing"
)

func TestCORSOnAPIOnly(t *testing.T) {
	_, srv := newTestApp(t)
	r := call(t, srv, "OPTIONS", "/api/ops", "", "")
	if r.code != http.StatusNoContent || r.header.Get("Access-Control-Allow-Origin") != "*" ||
		!strings.Contains(r.header.Get("Access-Control-Allow-Headers"), "x-pin") {
		t.Fatalf("preflight: %d %v", r.code, r.header)
	}
	if r := call(t, srv, "GET", "/", "", ""); r.header.Get("Access-Control-Allow-Origin") != "" {
		t.Fatal("pages must not carry CORS headers")
	}
}

func TestJSONResponsesAreNotCached(t *testing.T) {
	_, srv := newTestApp(t)
	r := call(t, srv, "GET", "/api/ping", "", "")
	if r.header.Get("Cache-Control") != "no-store" || !strings.HasPrefix(r.header.Get("Content-Type"), "application/json") {
		t.Fatalf("headers: %v", r.header)
	}
}

func TestOversizedBodyIsRejected(t *testing.T) {
	_, srv := newTestApp(t)
	big := `{"name":"x","doc":{"z":"` + strings.Repeat("a", MaxBody) + `"}}`
	if r := call(t, srv, "POST", "/api/serata", testPin, big); r.code != http.StatusBadRequest {
		t.Fatalf("oversized body: %d", r.code)
	}
}
