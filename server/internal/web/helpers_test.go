package web

import (
	"bufio"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/access"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/live"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/serate"
)

const testPin = "123456"

func newTestApp(t *testing.T) (*App, *httptest.Server) {
	t.Helper()
	st, err := serate.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	g, err := access.NewGuard(testPin)
	if err != nil {
		t.Fatal(err)
	}
	a := &App{Store: st, Hub: live.NewHub(), Guard: g, Version: "1.2.3"}
	srv := httptest.NewServer(a.Routes())
	t.Cleanup(srv.Close)
	return a, srv
}

type response struct {
	code   int
	header http.Header
	body   string
}

func (r response) json(t *testing.T) map[string]any {
	t.Helper()
	var m map[string]any
	if err := json.Unmarshal([]byte(r.body), &m); err != nil {
		t.Fatalf("not JSON: %q", r.body)
	}
	return m
}

func read(res *http.Response) response {
	defer func() { _ = res.Body.Close() }()
	b, _ := io.ReadAll(res.Body)
	return response{res.StatusCode, res.Header, string(b)}
}

// call sends a request as the current page does.
func call(t *testing.T, srv *httptest.Server, method, path, pin, body string) response {
	t.Helper()
	return ask(t, srv, method, path, pin, strconv.Itoa(DataFormat), body)
}

// stream opens the live updates for a device and returns the decoded events.
func stream(t *testing.T, srv *httptest.Server, client string) (<-chan map[string]any, func()) {
	t.Helper()
	res, err := http.Get(srv.URL + "/api/events?client=" + client + "&pin=" + testPin + "&format=" + strconv.Itoa(DataFormat))
	if err != nil {
		t.Fatal(err)
	}
	if res.StatusCode != http.StatusOK || res.Header.Get("Content-Type") != "text/event-stream" {
		t.Fatalf("events: %d %s", res.StatusCode, res.Header.Get("Content-Type"))
	}
	ch := make(chan map[string]any, 64)
	go func() {
		defer close(ch)
		sc := bufio.NewScanner(res.Body)
		for sc.Scan() {
			if line, ok := strings.CutPrefix(sc.Text(), "data: "); ok {
				var ev map[string]any
				if json.Unmarshal([]byte(line), &ev) == nil {
					ch <- ev
				}
			}
		}
	}()
	return ch, func() { _ = res.Body.Close() }
}

func waitFor(t *testing.T, ch <-chan map[string]any, typ string) map[string]any {
	t.Helper()
	timeout := time.After(3 * time.Second)
	for {
		select {
		case ev, ok := <-ch:
			if !ok {
				t.Fatalf("stream closed while waiting for %q", typ)
			}
			if ev["type"] == typ {
				return ev
			}
		case <-timeout:
			t.Fatalf("timed out waiting for %q", typ)
		}
	}
}

// serve runs a request straight through the app's routes.
func serve(a *App, method, path string) response {
	rec := httptest.NewRecorder()
	a.Routes().ServeHTTP(rec, httptest.NewRequest(method, path, nil))
	return response{rec.Code, rec.Header(), rec.Body.String()}
}
