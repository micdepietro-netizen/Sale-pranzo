// Package run esegue i comandi di sistema dell'installer. L'interfaccia
// Runner permette di sostituire i comandi veri nei test.
package run

import (
	"bufio"
	"bytes"
	"context"
	"fmt"
	"io"
	"os/exec"
	"strings"
)

// Runner esegue comandi.
type Runner interface {
	// Run esegue il comando e ne restituisce l'output (standard e di errore).
	Run(ctx context.Context, name string, args ...string) ([]byte, error)
	// Stream esegue il comando e passa ogni riga di output a onLine mentre arriva.
	Stream(ctx context.Context, onLine func(string), name string, args ...string) error
}

// Error è un comando non riuscito, con la fine del suo output.
type Error struct {
	Cmd    string
	Output string
	Err    error
}

func (e *Error) Error() string {
	msg := fmt.Sprintf("%s: %v", e.Cmd, e.Err)
	if tail := Tail(e.Output, 5); tail != "" {
		msg += "\n" + tail
	}
	return msg
}

func (e *Error) Unwrap() error { return e.Err }

// Tail restituisce le ultime n righe non vuote di un testo.
func Tail(s string, n int) string {
	var keep []string
	for _, l := range strings.Split(s, "\n") {
		if strings.TrimSpace(l) != "" {
			keep = append(keep, l)
		}
	}
	if len(keep) > n {
		keep = keep[len(keep)-n:]
	}
	return strings.Join(keep, "\n")
}

// Exec esegue i comandi veri. Env si aggiunge all'ambiente del processo.
type Exec struct {
	Env []string
}

func (x Exec) command(ctx context.Context, name string, args []string) *exec.Cmd {
	c := exec.CommandContext(ctx, name, args...)
	if len(x.Env) > 0 {
		c.Env = append(c.Environ(), x.Env...)
	}
	return c
}

func cmdline(name string, args []string) string {
	return strings.Join(append([]string{name}, args...), " ")
}

// Run esegue il comando e ne restituisce l'output.
func (x Exec) Run(ctx context.Context, name string, args ...string) ([]byte, error) {
	out, err := x.command(ctx, name, args).CombinedOutput()
	if err != nil {
		return out, &Error{Cmd: cmdline(name, args), Output: string(out), Err: err}
	}
	return out, nil
}

// Stream esegue il comando passando l'output una riga alla volta.
func (x Exec) Stream(ctx context.Context, onLine func(string), name string, args ...string) error {
	c := x.command(ctx, name, args)
	pr, pw := io.Pipe()
	c.Stdout, c.Stderr = pw, pw
	var all bytes.Buffer
	done := make(chan struct{})
	go func() {
		defer close(done)
		sc := bufio.NewScanner(pr)
		for sc.Scan() {
			all.WriteString(sc.Text() + "\n")
			onLine(sc.Text())
		}
	}()
	err := c.Run()
	_ = pw.Close()
	<-done
	if err != nil {
		return &Error{Cmd: cmdline(name, args), Output: all.String(), Err: err}
	}
	return nil
}
