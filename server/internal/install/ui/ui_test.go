package ui

import (
	"bytes"
	"strings"
	"testing"
)

func lines(b *bytes.Buffer) []string { return strings.Split(strings.TrimRight(b.String(), "\n"), "\n") }

func TestPlainOutputHasNoColorCodes(t *testing.T) {
	var b bytes.Buffer
	u := New(&b, false, false)
	u.Title("Simulatore sale", "1.0")
	u.Plan([]string{"Controlli", "Server"})
	u.Phase(1, 2, "Controlli")
	u.Start("Utente root").Done("ok")
	u.Bullets("primo", "secondo")
	u.Box("Titolo", "riga")
	u.Error("errore")
	if strings.Contains(b.String(), "\033[") {
		t.Fatalf("plain output contains ANSI codes:\n%s", b.String())
	}
	for _, want := range []string{"Simulatore sale  1.0", "1. Controlli", "2. Server", "1/2  Controlli", "● Utente root · ok", "· primo", "• riga", "● errore"} {
		if !strings.Contains(b.String(), want) {
			t.Errorf("missing %q in:\n%s", want, b.String())
		}
	}
}

func TestColorsFollowTheState(t *testing.T) {
	var b bytes.Buffer
	u := New(&b, true, false)
	u.Start("a").Done("")
	u.Start("b").Warn("")
	u.Start("c").Fail("")
	out := b.String()
	for _, want := range []string{green + dot + reset + " a", yellow + dot + reset + " b", red + dot + reset + " c"} {
		if !strings.Contains(out, want) {
			t.Errorf("missing %q", want)
		}
	}
	if strings.Count(out, yellow+dot) != 4 { // three "in progress" + one warning
		t.Errorf("in-progress dots should be yellow: %q", out)
	}
}

func TestPlanDotsAreGrey(t *testing.T) {
	var b bytes.Buffer
	New(&b, true, false).Plan([]string{"x"})
	if !strings.Contains(b.String(), grey+dot+reset) {
		t.Fatalf("plan dots should be grey: %q", b.String())
	}
}

func TestLiveModeRewritesTheRunningLine(t *testing.T) {
	var b bytes.Buffer
	u := New(&b, false, true)
	u.Start("Pacchetti").Done("3")
	if got := b.String(); got != "   ● Pacchetti …\r\033[2K   ● Pacchetti · 3\n" {
		t.Fatalf("got %q", got)
	}
}

func TestLiveModeDoesNotOverwriteInterruptedLine(t *testing.T) {
	var b bytes.Buffer
	u := New(&b, false, true)
	s := u.Start("Login")
	u.Box("Apri il link", "https://example")
	s.Done("")
	out := b.String()
	if strings.Contains(out, "\r\033[2K") {
		t.Fatalf("a line interrupted by other output must not be rewritten: %q", out)
	}
	if !strings.HasPrefix(out, "   ● Login …\n") || !strings.HasSuffix(out, "   ● Login\n") {
		t.Fatalf("got %q", out)
	}
}

func TestNonLiveModeWritesEachState(t *testing.T) {
	var b bytes.Buffer
	u := New(&b, false, false)
	u.Start("x").Warn("attenzione")
	got := lines(&b)
	if len(got) != 2 || got[0] != "   ● x …" || got[1] != "   ● x · attenzione" {
		t.Fatalf("got %q", got)
	}
}

func TestBoxIsAligned(t *testing.T) {
	var b bytes.Buffer
	New(&b, false, false).Box("Corto", "una riga molto più lunga del titolo")
	var widths []int
	for _, l := range lines(&b) {
		if l == "" {
			continue
		}
		widths = append(widths, len([]rune(l)))
	}
	for _, w := range widths {
		if w != widths[0] {
			t.Fatalf("box lines have different widths %v:\n%s", widths, b.String())
		}
	}
}

func TestMultiLineBulletBecomesOneBulletPerLine(t *testing.T) {
	var b bytes.Buffer
	New(&b, false, false).Bullets("comando fallito\nriga due\n")
	if got := b.String(); got != "     · comando fallito\n     · riga due\n" {
		t.Fatalf("got %q", got)
	}
}

func TestBoxHighlightsLinks(t *testing.T) {
	var b bytes.Buffer
	New(&b, true, false).Box("Login", "Apri il link", "https://login.tailscale.com/a/x")
	if !strings.Contains(b.String(), bold+cyan+"• https://login.tailscale.com/a/x") {
		t.Fatalf("link not highlighted: %q", b.String())
	}
	if strings.Contains(b.String(), bold+cyan+"• Apri") {
		t.Fatal("plain text must not be highlighted")
	}
}
