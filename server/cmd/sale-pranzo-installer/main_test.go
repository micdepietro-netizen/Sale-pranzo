package main

import (
	"io"
	"os"
	"path/filepath"
	"runtime"
	"testing"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/prompt"
)

func TestIsTerminal(t *testing.T) {
	f, err := os.Create(filepath.Join(t.TempDir(), "f"))
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = f.Close() }()
	if isTerminal(f) {
		t.Fatal("a regular file is not a terminal")
	}
	_ = f.Close()
	if isTerminal(f) {
		t.Fatal("a closed file is not a terminal")
	}
}

func TestEchoForNonTerminalDoesNothing(t *testing.T) {
	f, _ := os.Create(filepath.Join(t.TempDir(), "f"))
	defer func() { _ = f.Close() }()
	if _, ok := echoFor(f).(prompt.NoEcho); !ok {
		t.Fatal("non-terminal input must not use stty")
	}
	// stty on a non-terminal fails quietly.
	e := sttyEcho{tty: f}
	e.Off()
	e.On()
}

func TestDepsUseTheRealSystem(t *testing.T) {
	env := map[string]string{"SALE_PRANZO_PIN": "123456"}
	d := deps(os.Stdin, io.Discard, false, func(k string) string { return env[k] })
	if d.Root != "/" || d.Arch != runtime.GOARCH || d.PinEnv != "123456" || d.Version != version {
		t.Fatalf("deps: %+v", d)
	}
	if d.UI == nil || d.Run == nil || d.FS == nil || d.Get == nil || d.Ping == nil || d.Server == nil || d.In == nil || d.Echo == nil {
		t.Fatal("every dependency must be set")
	}
}
