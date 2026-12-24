package web

import (
	"net/http"
	"strings"
	"testing"
	"time"
)

func TestStreamStartsWithEveningsAndPresence(t *testing.T) {
	_, srv := newTestApp(t)
	call(t, srv, "POST", "/api/serata", testPin, `{"name":"s","doc":{}}`)
	ev, stop := stream(t, srv, "tablet")
	defer stop()
	hello := waitFor(t, ev, "hello")
	if len(hello["list"].([]any)) != 1 || hello["version"] != "1.2.3" {
		t.Fatalf("hello: %v", hello)
	}
	waitFor(t, ev, "presence")
}

func TestChangesReachOtherDevicesLive(t *testing.T) {
	_, srv := newTestApp(t)
	call(t, srv, "POST", "/api/serata", testPin, `{"name":"s","doc":{}}`)
	ev, stop := stream(t, srv, "tablet")
	defer stop()
	waitFor(t, ev, "hello")

	call(t, srv, "POST", "/api/ops", testPin, `{"name":"s","client":"phone","ops":[{"k":"t","id":"a","v":{"x":1}}]}`)
	if got := waitFor(t, ev, "ops"); got["from"] != "phone" || got["name"] != "s" || len(got["ops"].([]any)) != 1 {
		t.Fatalf("ops: %v", got)
	}

	call(t, srv, "POST", "/api/serata", testPin, `{"name":"n","client":"phone","doc":{}}`)
	if got := waitFor(t, ev, "replace"); got["name"] != "n" || got["from"] != "phone" {
		t.Fatalf("replace: %v", got)
	}
	if got := waitFor(t, ev, "list"); len(got["list"].([]any)) != 2 {
		t.Fatalf("list: %v", got)
	}

	call(t, srv, "DELETE", "/api/serata?name=n", testPin, "")
	if got := waitFor(t, ev, "deleted"); got["name"] != "n" {
		t.Fatalf("deleted: %v", got)
	}
}

func TestKeptSerataSendsNoUpdate(t *testing.T) {
	a, srv := newTestApp(t)
	call(t, srv, "POST", "/api/serata", testPin, `{"name":"s","doc":{}}`)
	ch := a.Hub.Subscribe("watcher")
	call(t, srv, "POST", "/api/serata", testPin, `{"name":"s","keep":true,"doc":{}}`)
	call(t, srv, "POST", "/api/presence", testPin, `{"client":"marker"}`)
	// Messages arrive in order: the first one must be the marker, not a replace.
	select {
	case b := <-ch:
		if !strings.Contains(string(b), `"type":"presence"`) {
			t.Fatalf("a kept serata must not be announced: got %s", b)
		}
	case <-time.After(time.Second):
		t.Fatal("no message")
	}
}

func TestPresenceIsSharedAndClearedOnDisconnect(t *testing.T) {
	a, srv := newTestApp(t)
	ev, stop := stream(t, srv, "tablet")
	waitFor(t, ev, "hello")
	waitFor(t, ev, "presence")
	if r := call(t, srv, "POST", "/api/presence", testPin, `{"client":"tablet","name":"Anna","device":"Tablet","serata":"s","sel":"a"}`); r.code != http.StatusOK {
		t.Fatalf("presence: %d", r.code)
	}
	got := waitFor(t, ev, "presence")
	if list := got["list"].([]any); len(list) != 1 || list[0].(map[string]any)["name"] != "Anna" {
		t.Fatalf("presence: %v", got)
	}
	stop()
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if len(a.Hub.PresenceList()) == 0 {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("presence kept after the device disconnected")
}

func TestPresenceNeedsAClient(t *testing.T) {
	_, srv := newTestApp(t)
	if r := call(t, srv, "POST", "/api/presence", testPin, `{"name":"x"}`); r.code != http.StatusBadRequest {
		t.Fatalf("got %d", r.code)
	}
}

func TestKeepAliveIsSent(t *testing.T) {
	old := KeepAlive
	KeepAlive = 20 * time.Millisecond
	t.Cleanup(func() { KeepAlive = old })
	_, srv := newTestApp(t)
	res, err := http.Get(srv.URL + "/api/events?client=k&pin=" + testPin + "&format=2")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = res.Body.Close() }()
	buf := make([]byte, 4096)
	got := ""
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		n, err := res.Body.Read(buf)
		got += string(buf[:n])
		if err != nil || strings.Contains(got, ": ping") {
			break
		}
	}
	if !strings.Contains(got, ": ping") {
		t.Fatalf("no keep-alive in %q", got)
	}
}
