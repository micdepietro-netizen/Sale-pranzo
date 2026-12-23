package live

import (
	"encoding/json"
	"testing"
	"time"
)

func next(t *testing.T, ch chan []byte) map[string]any {
	t.Helper()
	select {
	case b := <-ch:
		var m map[string]any
		if err := json.Unmarshal(b, &m); err != nil {
			t.Fatal(err)
		}
		return m
	case <-time.After(time.Second):
		t.Fatal("no message")
	}
	return nil
}

func TestBroadcastReachesEverySubscriber(t *testing.T) {
	h := NewHub()
	a, b := h.Subscribe("a"), h.Subscribe("b")
	h.Broadcast(map[string]string{"type": "ops"})
	if next(t, a)["type"] != "ops" || next(t, b)["type"] != "ops" {
		t.Fatal("message not delivered")
	}
}

func TestBroadcastSkipsUnencodableMessages(t *testing.T) {
	h := NewHub()
	ch := h.Subscribe("a")
	h.Broadcast(map[string]any{"bad": make(chan int)})
	if len(ch) != 0 {
		t.Fatal("an unencodable message must not be sent")
	}
}

func TestSlowSubscriberNeverBlocksBroadcast(t *testing.T) {
	h := NewHub()
	ch := h.Subscribe("slow")
	done := make(chan struct{})
	go func() {
		for i := 0; i < Buffer*3; i++ {
			h.Broadcast(map[string]int{"i": i})
		}
		close(done)
	}()
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("Broadcast blocked on a full subscriber")
	}
	if len(ch) != Buffer {
		t.Fatalf("buffer holds %d, want %d", len(ch), Buffer)
	}
}

func TestPresenceIsBroadcast(t *testing.T) {
	h := NewHub()
	ch := h.Subscribe("tablet")
	h.SetPresence(Presence{Client: "tablet", Name: "Anna", Device: "Tablet sala", Serata: "31/12", Sel: "t1"})
	m := next(t, ch)
	list := m["list"].([]any)
	if m["type"] != "presence" || len(list) != 1 || list[0].(map[string]any)["name"] != "Anna" {
		t.Fatalf("presence message: %v", m)
	}
}

func TestUnsubscribeRemovesPresenceOnlyWhenLastStreamCloses(t *testing.T) {
	h := NewHub()
	first, second := h.Subscribe("phone"), h.Subscribe("phone")
	h.SetPresence(Presence{Client: "phone", Name: "Luca"})
	h.Unsubscribe(first)
	if len(h.PresenceList()) != 1 {
		t.Fatal("presence removed while another stream of the device is open")
	}
	h.Unsubscribe(second)
	if len(h.PresenceList()) != 0 {
		t.Fatal("presence kept after the last stream closed")
	}
}

func TestStalePresenceExpires(t *testing.T) {
	h := NewHub()
	now := time.Unix(1_000_000, 0)
	h.now = func() time.Time { return now }
	h.SetPresence(Presence{Client: "old"})
	now = now.Add(PresenceTTL + time.Second)
	h.SetPresence(Presence{Client: "new"})
	list := h.PresenceList()
	if len(list) != 1 || list[0].Client != "new" {
		t.Fatalf("list = %+v, want only the fresh device", list)
	}
}
