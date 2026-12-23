package prompt

import (
	"bytes"
	"errors"
	"io"
	"strings"
	"testing"
)

type countingEcho struct{ off, on int }

func (c *countingEcho) Off() { c.off++ }
func (c *countingEcho) On()  { c.on++ }

func TestPinAcceptedWhenRepeated(t *testing.T) {
	echo := &countingEcho{}
	var out bytes.Buffer
	pin, err := Pin(strings.NewReader("123456\n123456\n"), &out, echo)
	if err != nil || pin != "123456" {
		t.Fatalf("got %q %v", pin, err)
	}
	if echo.off != 2 || echo.on != 2 {
		t.Fatalf("echo must be hidden for both entries and restored: %+v", echo)
	}
}

func TestPinRetriesOnBadOrMismatched(t *testing.T) {
	var out bytes.Buffer
	pin, err := Pin(strings.NewReader("12345\n111111\n222222\n 654321 \n654321\n"), &out, NoEcho{})
	if err != nil || pin != "654321" {
		t.Fatalf("got %q %v", pin, err)
	}
	if !strings.Contains(out.String(), "6 cifre") || !strings.Contains(out.String(), "non coincidono") {
		t.Fatalf("missing hints:\n%s", out.String())
	}
}

func TestPinGivesUpAfterAttempts(t *testing.T) {
	in := strings.Repeat("abc\n", Attempts)
	if _, err := Pin(strings.NewReader(in), io.Discard, NoEcho{}); !errors.Is(err, ErrTooManyAttempts) {
		t.Fatalf("got %v", err)
	}
}

func TestPinEndOfInput(t *testing.T) {
	if _, err := Pin(strings.NewReader(""), io.Discard, NoEcho{}); !errors.Is(err, io.EOF) {
		t.Fatalf("first entry: got %v", err)
	}
	if _, err := Pin(strings.NewReader("123456\n"), io.Discard, NoEcho{}); !errors.Is(err, io.EOF) {
		t.Fatalf("second entry: got %v", err)
	}
}

func TestPinWithoutFinalNewline(t *testing.T) {
	pin, err := Pin(strings.NewReader("123456\n123456"), io.Discard, NoEcho{})
	if err != nil || pin != "123456" {
		t.Fatalf("got %q %v", pin, err)
	}
}
