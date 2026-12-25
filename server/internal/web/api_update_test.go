package web

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/update"
)

type updateServer struct {
	app *App
	srv *httptest.Server
	dir string
	now time.Time
}

func newUpdateServer(t *testing.T) *updateServer {
	t.Helper()
	a, srv := newTestApp(t)
	u := &updateServer{app: a, srv: srv, dir: t.TempDir(), now: time.Now()}
	a.Updates = UpdateFiles{
		Request: filepath.Join(u.dir, "update-request"),
		Status:  filepath.Join(u.dir, "stato.json"),
		Enabled: filepath.Join(u.dir, "enabled"),
	}
	a.now = func() time.Time { return u.now }
	// As installed: a link, like the one systemd makes to enable a unit.
	if err := os.Symlink("/nowhere", a.Updates.Enabled); err != nil {
		t.Fatal(err)
	}
	return u
}

func (u *updateServer) state(t *testing.T, state update.State, age time.Duration) {
	t.Helper()
	b, _ := json.Marshal(update.Status{State: state, Version: "v3.0.0", Latest: "v3.1.0", At: u.now.Add(-age).UnixMilli()})
	if err := os.WriteFile(u.app.Updates.Status, b, 0o644); err != nil {
		t.Fatal(err)
	}
}

func (u *updateServer) post(t *testing.T, body string) response {
	t.Helper()
	return call(t, u.srv, "POST", "/api/update", testPin, body)
}

func (u *updateServer) request() string {
	b, err := os.ReadFile(u.app.Updates.Request)
	if err != nil {
		return "<none>"
	}
	return string(b)
}

const check, install = `{"action":"check"}`, `{"action":"install"}`

func TestUpdateNeedsThePin(t *testing.T) {
	u := newUpdateServer(t)
	for _, m := range []string{"GET", "POST"} {
		if r := call(t, u.srv, m, "/api/update", "", install); r.code != http.StatusUnauthorized {
			t.Errorf("%s: %d", m, r.code)
		}
	}
	if u.request() != "<none>" {
		t.Fatal("no request without the code")
	}
}

func TestUpdateState(t *testing.T) {
	u := newUpdateServer(t)
	r := call(t, u.srv, "GET", "/api/update", testPin, "")
	if r.code != http.StatusOK || r.body != `{"status":null,"version":"1.2.3"}`+"\n" {
		t.Fatalf("never checked: %d %q", r.code, r.body)
	}
	u.state(t, update.Available, time.Hour)
	r = call(t, u.srv, "GET", "/api/update", testPin, "")
	s, _ := r.json(t)["status"].(map[string]any)
	if s["state"] != "available" || s["version"] != "v3.0.0" || s["latest"] != "v3.1.0" || s["error"] != "" {
		t.Fatalf("%q", r.body)
	}
	if err := os.WriteFile(u.app.Updates.Status, []byte("{"), 0o644); err != nil {
		t.Fatal(err)
	}
	if r = call(t, u.srv, "GET", "/api/update", testPin, ""); r.json(t)["status"] != nil {
		t.Fatalf("unreadable state: %q", r.body)
	}
}

func TestAnUpdateLeftHalfWayIsNotInProgressForEver(t *testing.T) {
	for _, state := range []update.State{update.Checking, update.Installing} {
		u := newUpdateServer(t)
		u.state(t, state, staleAfter+time.Second)
		r := call(t, u.srv, "GET", "/api/update", testPin, "")
		s, _ := r.json(t)["status"].(map[string]any)
		if s["state"] != "failed" || s["error"] == "" {
			t.Fatalf("%s: %q", state, r.body)
		}
		if r = u.post(t, check); r.code != http.StatusAccepted {
			t.Fatalf("%s: %d", state, r.code)
		}
	}
}

func TestAskForAnUpdate(t *testing.T) {
	u := newUpdateServer(t)
	r := u.post(t, check)
	if r.code != http.StatusAccepted || r.body != `{"ok":true}`+"\n" || u.request() != "check" {
		t.Fatalf("%d %q %q", r.code, r.body, u.request())
	}
	// One check a minute, from any device.
	u.now = u.now.Add(59 * time.Second)
	if r = u.post(t, check); r.code != http.StatusTooManyRequests || r.json(t)["error"] == nil {
		t.Fatalf("too soon: %d %q", r.code, r.body)
	}
	if got := r.header.Get("Retry-After"); got != "1" {
		t.Fatalf("seconds left: %q", got)
	}
	// Confirming right after the check is allowed.
	if r = u.post(t, install); r.code != http.StatusAccepted || u.request() != "install" {
		t.Fatalf("install: %d %q", r.code, u.request())
	}
	// A later check does not take back an install still waiting.
	u.now = u.now.Add(time.Second)
	if r = u.post(t, check); r.code != http.StatusAccepted || u.request() != "install" {
		t.Fatalf("check over install: %d %q", r.code, u.request())
	}
	left, _ := os.ReadDir(u.dir)
	if len(left) != 2 {
		t.Fatalf("temporary files left: %v", left)
	}
}

func TestUpdateRefusals(t *testing.T) {
	u := newUpdateServer(t)
	for _, body := range []string{``, `garbage`, `{}`, `{"action":"v9.9.9"}`, `{"action":"Install"}`, `{"action":"rollback"}`} {
		if r := u.post(t, body); r.code != http.StatusBadRequest || r.json(t)["error"] == nil {
			t.Errorf("%q: %d", body, r.code)
		}
	}
	for _, state := range []update.State{update.Checking, update.Installing} {
		u.state(t, state, time.Second)
		for _, body := range []string{check, install} {
			if r := u.post(t, body); r.code != http.StatusConflict || r.json(t)["error"] == nil {
				t.Errorf("%s %s: %d", state, body, r.code)
			}
		}
	}
	if u.request() != "<none>" {
		t.Fatalf("refused requests leave nothing: %q", u.request())
	}
	// A refused request does not count for the one a minute.
	u.state(t, update.Updated, time.Second)
	if r := u.post(t, check); r.code != http.StatusAccepted {
		t.Fatalf("%d", r.code)
	}
}

func TestUpdatesNotInstalled(t *testing.T) {
	u := newUpdateServer(t)
	if err := os.Remove(u.app.Updates.Enabled); err != nil {
		t.Fatal(err)
	}
	for _, m := range []string{"GET", "POST"} {
		r := call(t, u.srv, m, "/api/update", testPin, check)
		if r.code != http.StatusServiceUnavailable || r.json(t)["error"] == nil {
			t.Errorf("%s: %d %q", m, r.code, r.body)
		}
	}
	// An app set up without them answers the same.
	_, srv := newTestApp(t)
	if r := call(t, srv, "GET", "/api/update", testPin, ""); r.code != http.StatusServiceUnavailable {
		t.Fatalf("%d", r.code)
	}
}

func TestUpdateRequestNotWritten(t *testing.T) {
	u := newUpdateServer(t)
	u.app.Updates.Request = filepath.Join(u.dir, "missing", "update-request")
	if r := u.post(t, check); r.code != http.StatusInternalServerError || r.json(t)["error"] == nil {
		t.Fatalf("%d %q", r.code, r.body)
	}
	u.app.Updates.Request = filepath.Join(u.dir, "taken")
	if err := os.MkdirAll(filepath.Join(u.app.Updates.Request, "x"), 0o755); err != nil {
		t.Fatal(err)
	}
	// The failure does not use up the request of this minute.
	if r := u.post(t, check); r.code != http.StatusInternalServerError {
		t.Fatalf("%d", r.code)
	}
}

func TestTooSoonSaysTheSecondsLeft(t *testing.T) {
	u := newUpdateServer(t)
	u.post(t, check)
	start := u.now
	for _, c := range []struct {
		after time.Duration
		want  string
	}{{0, "60"}, {time.Millisecond, "60"}, {15 * time.Second, "45"}, {time.Minute - time.Millisecond, "1"}} {
		u.now = start.Add(c.after)
		r := u.post(t, check)
		if r.code != http.StatusTooManyRequests || r.header.Get("Retry-After") != c.want {
			t.Errorf("after %s: %d, Retry-After %q", c.after, r.code, r.header.Get("Retry-After"))
		}
		// The page inside the app, of another origin, may read it.
		if got := r.header.Get("Access-Control-Expose-Headers"); got != "Retry-After" {
			t.Errorf("exposed: %q", got)
		}
	}
}
