package run

import (
	"context"
	"errors"
	"os/exec"
	"strings"
	"testing"
)

func TestRunReturnsOutput(t *testing.T) {
	out, err := Exec{}.Run(context.Background(), "sh", "-c", "echo out; echo err >&2")
	if err != nil || !strings.Contains(string(out), "out") || !strings.Contains(string(out), "err") {
		t.Fatalf("got %q %v", out, err)
	}
}

func TestRunErrorCarriesCommandAndOutput(t *testing.T) {
	_, err := Exec{}.Run(context.Background(), "sh", "-c", "echo perché; exit 3")
	var re *Error
	if !errors.As(err, &re) {
		t.Fatalf("got %T %v", err, err)
	}
	var exitErr *exec.ExitError
	if !errors.As(err, &exitErr) || exitErr.ExitCode() != 3 {
		t.Fatalf("exit code not kept: %v", err)
	}
	if !strings.HasPrefix(err.Error(), "sh -c echo perché; exit 3: ") || !strings.HasSuffix(err.Error(), "\nperché") {
		t.Fatalf("message: %q", err.Error())
	}
}

func TestErrorWithoutOutput(t *testing.T) {
	e := &Error{Cmd: "x", Err: errors.New("boom")}
	if e.Error() != "x: boom" {
		t.Fatalf("got %q", e.Error())
	}
}

func TestEnvIsAdded(t *testing.T) {
	out, err := Exec{Env: []string{"SALE_TEST=42"}}.Run(context.Background(), "sh", "-c", "echo $SALE_TEST")
	if err != nil || strings.TrimSpace(string(out)) != "42" {
		t.Fatalf("got %q %v", out, err)
	}
}

func TestStreamDeliversLinesInOrder(t *testing.T) {
	var got []string
	err := Exec{}.Stream(context.Background(), func(l string) { got = append(got, l) }, "sh", "-c", "echo a; echo b >&2; echo c")
	if err != nil || strings.Join(got, ",") != "a,b,c" {
		t.Fatalf("got %v %v", got, err)
	}
}

func TestStreamError(t *testing.T) {
	err := Exec{}.Stream(context.Background(), func(string) {}, "sh", "-c", "echo ultimo; exit 1")
	var re *Error
	if !errors.As(err, &re) || !strings.Contains(re.Output, "ultimo") {
		t.Fatalf("got %v", err)
	}
}

func TestTail(t *testing.T) {
	if got := Tail("a\n\nb\nc\n\n", 2); got != "b\nc" {
		t.Fatalf("got %q", got)
	}
	if got := Tail("", 3); got != "" {
		t.Fatalf("got %q", got)
	}
}
