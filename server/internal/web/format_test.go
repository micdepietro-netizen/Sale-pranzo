package web

import (
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/access"
)

// ask sends a request that names format, in the header and, when query is set,
// in the address. "" names none.
func ask(t *testing.T, srv *httptest.Server, method, path, pin, format, body string) response {
	t.Helper()
	req, err := http.NewRequest(method, srv.URL+path, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("X-Pin", pin)
	if format != "" {
		req.Header.Set("X-Format", format)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	return read(res)
}

// guarded are the routes that an old page must not use.
var guarded = []struct{ method, path, body string }{
	{"POST", "/api/auth", `{"pin":"123456"}`},
	{"GET", "/api/list", ""},
	{"GET", "/api/serata?name=x", ""},
	{"POST", "/api/serata", `{"name":"x","doc":{}}`},
	{"DELETE", "/api/serata?name=x", ""},
	{"POST", "/api/ops", `{"name":"x","ops":[]}`},
	{"POST", "/api/presence", `{"client":"a"}`},
}

func TestOldPagesAreRefused(t *testing.T) {
	a, srv := newTestApp(t)
	old := []string{"", strconv.Itoa(DataFormat - 1), "0", "abc"}
	for _, r := range guarded {
		for _, format := range old {
			res := ask(t, srv, r.method, r.path, testPin, format, r.body)
			if res.code != http.StatusUpgradeRequired {
				t.Errorf("%s %s format %q: %d %s", r.method, r.path, format, res.code, res.body)
				continue
			}
			msg, _ := res.json(t)["error"].(string)
			host := strings.TrimPrefix(srv.URL, "http://")
			if !strings.Contains(msg, "vecchia") || !strings.Contains(msg, host) {
				t.Errorf("%s %s: message %q", r.method, r.path, msg)
			}
		}
	}
	if list := a.Store.List(); len(list) != 0 {
		t.Errorf("an old page wrote: %v", list)
	}
}

func TestEqualAndNewerPagesPass(t *testing.T) {
	_, srv := newTestApp(t)
	for _, format := range []string{strconv.Itoa(DataFormat), strconv.Itoa(DataFormat + 1)} {
		for _, r := range guarded {
			res := ask(t, srv, r.method, r.path, testPin, format, r.body)
			if res.code == http.StatusUpgradeRequired {
				t.Errorf("%s %s format %s: refused", r.method, r.path, format)
			}
		}
	}
}

func TestEventsTakeTheFormatFromTheAddress(t *testing.T) {
	_, srv := newTestApp(t)
	for _, q := range []string{"", "&format=1", "&format=x"} {
		res := ask(t, srv, "GET", "/api/events?client=a&pin="+testPin+q, "", "", "")
		if res.code != http.StatusUpgradeRequired {
			t.Errorf("events %q: %d", q, res.code)
		}
	}
	_, stop := stream(t, srv, "a")
	stop()
}

func TestAWrongCodeStillCounts(t *testing.T) {
	_, srv := newTestApp(t)
	// An old page with the right code does not count as an attempt.
	for i := 0; i < access.MaxFails+2; i++ {
		if res := ask(t, srv, "GET", "/api/list", testPin, "", ""); res.code != http.StatusUpgradeRequired {
			t.Fatalf("old page: %d", res.code)
		}
	}
	for i := 0; i < access.MaxFails; i++ {
		if res := ask(t, srv, "POST", "/api/auth", "", "", `{"pin":"000000"}`); res.code != http.StatusUnauthorized {
			t.Fatalf("wrong code from an old page: %d", res.code)
		}
	}
	if res := ask(t, srv, "GET", "/api/list", testPin, "", ""); res.code != http.StatusTooManyRequests {
		t.Fatalf("after too many wrong codes: %d", res.code)
	}
}

func TestOldPagesKeepWhatUpdatesThem(t *testing.T) {
	srv := newUpdateServer(t).srv
	for _, path := range []string{"/", "/app", "/simulatore-sale.apk", "/api/ping", "/api/update"} {
		if res := ask(t, srv, "GET", path, testPin, "", ""); res.code == http.StatusUpgradeRequired {
			t.Errorf("GET %s refused", path)
		}
	}
	if res := ask(t, srv, "POST", "/api/update", testPin, "", `{"action":"check"}`); res.code != http.StatusAccepted {
		t.Errorf("update request: %d %s", res.code, res.body)
	}
}

func TestThePageMayNameItsFormatFromTheCopy(t *testing.T) {
	_, srv := newTestApp(t)
	res := ask(t, srv, "OPTIONS", "/api/list", "", "", "")
	if h := res.header.Get("Access-Control-Allow-Headers"); !strings.Contains(h, "x-format") {
		t.Errorf("allowed headers: %q", h)
	}
}

func TestThePingNamesTheFormat(t *testing.T) {
	_, srv := newTestApp(t)
	res := ask(t, srv, "GET", "/api/ping", "", "", "")
	if got := res.json(t)["format"]; got != float64(DataFormat) {
		t.Errorf("format: %v", got)
	}
}
