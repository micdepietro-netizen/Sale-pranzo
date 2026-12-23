package access

import (
	"errors"
	"net/http/httptest"
	"testing"
	"time"
)

const pin = "123456"

func newGuard(t *testing.T) (*Guard, *time.Time) {
	t.Helper()
	g, err := NewGuard(pin)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Unix(1_000_000, 0)
	g.now = func() time.Time { return now }
	return g, &now
}

func TestValidPin(t *testing.T) {
	cases := map[string]bool{
		"123456": true, "000000": true,
		"12345": false, "1234567": false, "12a456": false, "": false, " 12345": false,
		"١٢٣٤٥٦": false, // Arabic-Indic digits are not accepted
	}
	for in, want := range cases {
		if got := ValidPin(in); got != want {
			t.Errorf("ValidPin(%q) = %v, want %v", in, got, want)
		}
	}
}

func TestNewGuardRejectsBadPin(t *testing.T) {
	if _, err := NewGuard("12345"); !errors.Is(err, ErrBadPin) {
		t.Fatalf("got %v, want ErrBadPin", err)
	}
}

func TestRightAndWrongPin(t *testing.T) {
	g, _ := newGuard(t)
	r := httptest.NewRequest("GET", "/", nil)
	if g.Check(r, pin) != OK {
		t.Fatal("right pin refused")
	}
	if g.Check(r, "654321") != Wrong {
		t.Fatal("wrong pin accepted")
	}
	if g.Check(r, "") != Wrong {
		t.Fatal("empty pin accepted")
	}
}

func TestBlockedAfterMaxFailsEvenWithRightPin(t *testing.T) {
	g, _ := newGuard(t)
	r := httptest.NewRequest("GET", "/", nil)
	for i := 0; i < MaxFails; i++ {
		if got := g.Check(r, "000000"); got != Wrong {
			t.Fatalf("attempt %d: got %v, want Wrong", i+1, got)
		}
	}
	if got := g.Check(r, pin); got != Blocked {
		t.Fatalf("after %d failures: got %v, want Blocked", MaxFails, got)
	}
}

func TestBlockIsPerAddress(t *testing.T) {
	g, _ := newGuard(t)
	bad := httptest.NewRequest("GET", "/", nil)
	bad.RemoteAddr = "100.64.0.1:1000"
	other := httptest.NewRequest("GET", "/", nil)
	other.RemoteAddr = "100.64.0.2:1000"
	for i := 0; i < MaxFails; i++ {
		g.Check(bad, "000000")
	}
	if g.Check(other, pin) != OK {
		t.Fatal("another address must not be blocked")
	}
}

func TestBlockEndsAfterWindow(t *testing.T) {
	g, now := newGuard(t)
	r := httptest.NewRequest("GET", "/", nil)
	for i := 0; i < MaxFails; i++ {
		g.Check(r, "000000")
	}
	*now = now.Add(Window + time.Second)
	if g.Check(r, pin) != OK {
		t.Fatal("block should end after the window")
	}
}

func TestRightPinResetsTheCount(t *testing.T) {
	g, _ := newGuard(t)
	r := httptest.NewRequest("GET", "/", nil)
	for i := 0; i < MaxFails-1; i++ {
		g.Check(r, "000000")
	}
	if g.Check(r, pin) != OK {
		t.Fatal("right pin refused before the limit")
	}
	for i := 0; i < MaxFails-1; i++ {
		if g.Check(r, "000000") != Wrong {
			t.Fatalf("count did not restart from zero (attempt %d)", i+1)
		}
	}
}

func TestClientIP(t *testing.T) {
	r := httptest.NewRequest("GET", "/", nil)
	r.RemoteAddr = "100.64.0.9:5555"
	if got := ClientIP(r); got != "100.64.0.9" {
		t.Errorf("with port: got %q", got)
	}
	r.RemoteAddr = "100.64.0.9"
	if got := ClientIP(r); got != "100.64.0.9" {
		t.Errorf("without port: got %q", got)
	}
}
