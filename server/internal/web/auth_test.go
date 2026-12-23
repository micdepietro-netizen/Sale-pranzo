package web

import (
	"net/http"
	"testing"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/access"
)

func TestPingNeedsNoPin(t *testing.T) {
	_, srv := newTestApp(t)
	r := call(t, srv, "GET", "/api/ping", "", "")
	m := r.json(t)
	if r.code != http.StatusOK || m["app"] != "sale-pranzo" || m["version"] != "1.2.3" {
		t.Fatalf("ping: %d %v", r.code, m)
	}
}

func TestAuthChecksThePin(t *testing.T) {
	_, srv := newTestApp(t)
	if r := call(t, srv, "POST", "/api/auth", "", `{"pin":"123456"}`); r.code != http.StatusOK {
		t.Fatalf("right pin: %d", r.code)
	}
	r := call(t, srv, "POST", "/api/auth", "", `{"pin":"654321"}`)
	if r.code != http.StatusUnauthorized || r.json(t)["error"] == nil {
		t.Fatalf("wrong pin: %d %s", r.code, r.body)
	}
	if r := call(t, srv, "POST", "/api/auth", "", `garbage`); r.code != http.StatusUnauthorized {
		t.Fatalf("malformed body counts as a wrong pin: %d", r.code)
	}
}

func TestProtectedRoutesNeedThePin(t *testing.T) {
	_, srv := newTestApp(t)
	routes := []struct{ method, path string }{
		{"GET", "/api/list"}, {"GET", "/api/serata?name=x"}, {"POST", "/api/serata"},
		{"DELETE", "/api/serata?name=x"}, {"POST", "/api/ops"}, {"GET", "/api/events"}, {"POST", "/api/presence"},
		{"GET", "/api/update"}, {"POST", "/api/update"},
	}
	for _, rt := range routes {
		if r := call(t, srv, rt.method, rt.path, "", ""); r.code != http.StatusUnauthorized {
			t.Errorf("%s %s without pin: %d, want 401", rt.method, rt.path, r.code)
		}
	}
}

func TestPinAlsoAcceptedInQuery(t *testing.T) {
	_, srv := newTestApp(t)
	if r := call(t, srv, "GET", "/api/list?pin="+testPin, "", ""); r.code != http.StatusOK {
		t.Fatalf("pin in query: %d", r.code)
	}
}

func TestTooManyWrongPinsBlockTheAddress(t *testing.T) {
	_, srv := newTestApp(t)
	for i := 0; i < access.MaxFails; i++ {
		call(t, srv, "GET", "/api/list", "000000", "")
	}
	r := call(t, srv, "GET", "/api/list", testPin, "")
	if r.code != http.StatusTooManyRequests || r.json(t)["error"] == nil {
		t.Fatalf("blocked address: %d %s", r.code, r.body)
	}
}
