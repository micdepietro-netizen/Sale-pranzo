package web

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/serate"
)

func TestCreateGetReplaceDelete(t *testing.T) {
	_, srv := newTestApp(t)
	doc := `{"name":"31/12","by":"Anna","doc":{"t":{"a":{"x":1}},"r":{"7":{"p":4}},"ro":["7"]}}`
	r := call(t, srv, "POST", "/api/serata", testPin, doc)
	if r.code != http.StatusOK || r.json(t)["seq"].(float64) != 1 {
		t.Fatalf("create: %d %s", r.code, r.body)
	}
	r = call(t, srv, "GET", "/api/serata?name=31%2F12", testPin, "")
	if r.code != http.StatusOK || r.json(t)["by"] != "Anna" {
		t.Fatalf("get: %d %s", r.code, r.body)
	}
	if r := call(t, srv, "POST", "/api/serata", testPin, doc); r.json(t)["seq"].(float64) != 2 {
		t.Fatalf("replace must bump seq: %s", r.body)
	}
	if r := call(t, srv, "POST", "/api/serata", testPin, `{"name":"31/12","keep":true,"doc":{}}`); r.json(t)["kept"] != true {
		t.Fatalf("keep: %s", r.body)
	}
	if r := call(t, srv, "DELETE", "/api/serata?name=31%2F12", testPin, ""); r.code != http.StatusOK {
		t.Fatalf("delete: %d", r.code)
	}
	if r := call(t, srv, "GET", "/api/serata?name=31%2F12", testPin, ""); r.code != http.StatusNotFound {
		t.Fatalf("get after delete: %d", r.code)
	}
}

func TestListIsNewestFirst(t *testing.T) {
	_, srv := newTestApp(t)
	call(t, srv, "POST", "/api/serata", testPin, `{"name":"a","doc":{}}`)
	call(t, srv, "POST", "/api/serata", testPin, `{"name":"b","doc":{}}`)
	r := call(t, srv, "GET", "/api/list", testPin, "")
	var list []map[string]any
	if err := json.Unmarshal([]byte(r.body), &list); err != nil || len(list) != 2 {
		t.Fatalf("list: %s", r.body)
	}
}

func TestPutRejectsBadInput(t *testing.T) {
	_, srv := newTestApp(t)
	if r := call(t, srv, "POST", "/api/serata", testPin, `{"name":"  ","doc":{}}`); r.code != http.StatusBadRequest {
		t.Fatalf("blank name: %d", r.code)
	}
	if r := call(t, srv, "POST", "/api/serata", testPin, `nope`); r.code != http.StatusBadRequest {
		t.Fatalf("bad JSON: %d", r.code)
	}
	if r := call(t, srv, "PUT", "/api/serata", testPin, ``); r.code != http.StatusMethodNotAllowed {
		t.Fatalf("PUT: %d", r.code)
	}
}

func TestOpsAreAppliedAndStored(t *testing.T) {
	a, srv := newTestApp(t)
	call(t, srv, "POST", "/api/serata", testPin, `{"name":"s","doc":{}}`)
	r := call(t, srv, "POST", "/api/ops", testPin,
		`{"name":"s","client":"c","by":"Luca","ops":[{"k":"t","id":"a","v":{"x":5}},{"k":"r","id":"1","v":{"n":"A"}}]}`)
	if r.code != http.StatusOK || r.json(t)["seq"].(float64) != 2 {
		t.Fatalf("ops: %d %s", r.code, r.body)
	}
	b, _ := a.Store.Get("s")
	if !strings.Contains(string(b), `"a":{"x":5}`) || !strings.Contains(string(b), `"by":"Luca"`) {
		t.Fatalf("stored: %s", b)
	}
}

func TestOpsErrors(t *testing.T) {
	_, srv := newTestApp(t)
	if r := call(t, srv, "POST", "/api/ops", testPin, `{"name":"nope","ops":[]}`); r.code != http.StatusNotFound {
		t.Fatalf("missing serata: %d", r.code)
	}
	if r := call(t, srv, "POST", "/api/ops", testPin, `nope`); r.code != http.StatusBadRequest {
		t.Fatalf("bad JSON: %d", r.code)
	}
}

func TestMalformedDataIsRefused(t *testing.T) {
	_, srv := newTestApp(t)
	call(t, srv, "POST", "/api/serata", testPin, `{"name":"s","doc":{"t":{"a":{"x":1}}}}`)
	before := call(t, srv, "GET", "/api/serata?name=s", testPin, "").body
	for path, body := range map[string]string{
		"/api/serata": `{"name":"s","doc":{"m":[]}}`,
		"/api/ops":    `{"name":"s","ops":[{"k":"t","id":"a","v":null},{"k":"ro","v":3}]}`,
	} {
		if r := call(t, srv, "POST", path, testPin, body); r.code != http.StatusBadRequest {
			t.Errorf("%s: %d", path, r.code)
		}
	}
	if after := call(t, srv, "GET", "/api/serata?name=s", testPin, "").body; after != before {
		t.Errorf("changed: %s", after)
	}
}

func TestOkOnlyAfterTheArchiveIsWritten(t *testing.T) {
	dir := t.TempDir()
	store, err := serate.Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	app, _ := newTestApp(t)
	app.Store = store
	srv := httptest.NewServer(app.Routes())
	t.Cleanup(srv.Close)
	call(t, srv, "POST", "/api/serata", testPin, `{"name":"s","doc":{}}`)
	// A folder where the temporary file goes: nothing can be written.
	blocked := filepath.Join(dir, "serate.json.tmp")
	if err := os.Mkdir(blocked, 0o755); err != nil {
		t.Fatal(err)
	}
	change := `{"name":"s","ops":[{"k":"t","id":"a","v":{"x":1}}]}`
	for _, c := range [][3]string{
		{"POST", "/api/ops", change},
		{"POST", "/api/serata", `{"name":"s","keep":true,"doc":{}}`},
		{"POST", "/api/serata", `{"name":"new","doc":{}}`},
		{"DELETE", "/api/serata?name=new", ""},
		// Nor is what the file does not hold shown: the page would take it as kept.
		{"GET", "/api/serata?name=s", ""},
	} {
		if r := call(t, srv, c[0], c[1], testPin, c[2]); r.code != http.StatusServiceUnavailable {
			t.Errorf("%s %s: %d", c[0], c[1], r.code)
		}
	}
	if err := os.Remove(blocked); err != nil {
		t.Fatal(err)
	}
	// The same change again.
	if r := call(t, srv, "POST", "/api/ops", testPin, change); r.code != http.StatusOK {
		t.Fatalf("again: %d", r.code)
	}
}
