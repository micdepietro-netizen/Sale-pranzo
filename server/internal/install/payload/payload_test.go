package payload

import (
	"errors"
	"testing"
	"testing/fstest"
)

func withFiles(t *testing.T, f fstest.MapFS) {
	t.Helper()
	old := Files
	Files = f
	t.Cleanup(func() { Files = old })
}

func TestServerIncluded(t *testing.T) {
	withFiles(t, fstest.MapFS{"assets/" + ServerName: {Data: []byte("ELF")}})
	if b, err := Server(); err != nil || string(b) != "ELF" {
		t.Fatalf("got %q %v", b, err)
	}
}

func TestServerMissingOrEmpty(t *testing.T) {
	withFiles(t, fstest.MapFS{})
	if _, err := Server(); !errors.Is(err, ErrMissing) {
		t.Fatalf("missing: %v", err)
	}
	withFiles(t, fstest.MapFS{"assets/" + ServerName: {Data: nil}})
	if _, err := Server(); !errors.Is(err, ErrMissing) {
		t.Fatalf("empty: %v", err)
	}
}

func TestEmbeddedPlaceholderIsPresent(t *testing.T) {
	if _, err := embedded.ReadFile("assets/LEGGIMI.txt"); err != nil {
		t.Fatal(err)
	}
}
