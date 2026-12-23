// Comando sale-pranzo-installer: installa il simulatore in un Debian (ad
// esempio un container LXC di Proxmox). Va lanciato come root.
//
// Variabili d'ambiente facoltative:
//
//	SALE_PRANZO_PIN  codice di 6 cifre, per installare senza domande
//	NO_COLOR         disattiva i colori
package main

import (
	"bufio"
	"context"
	"fmt"
	"io"
	"os"
	"os/exec"
	"os/signal"
	"runtime"
	"syscall"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/osinfo"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/payload"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/prompt"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/run"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/tailscale"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/ui"
)

// version viene impostata dal flusso di release.
var version = "dev"

// isTerminal dice se il file è un terminale interattivo.
func isTerminal(f *os.File) bool {
	st, err := f.Stat()
	return err == nil && st.Mode()&os.ModeCharDevice != 0
}

// sttyEcho nasconde i caratteri digitati usando stty sul terminale.
type sttyEcho struct{ tty *os.File }

func (e sttyEcho) set(arg string) {
	c := exec.Command("stty", arg)
	c.Stdin = e.tty
	_ = c.Run()
}

func (e sttyEcho) Off() { e.set("-echo") }
func (e sttyEcho) On()  { e.set("echo") }

func echoFor(in *os.File) prompt.Echo {
	if isTerminal(in) {
		return sttyEcho{tty: in}
	}
	return prompt.NoEcho{}
}

func deps(in *os.File, out io.Writer, interactive bool, getenv func(string) string) install.Deps {
	color := interactive && getenv("NO_COLOR") == ""
	return install.Deps{
		UI:      ui.New(out, color, interactive),
		Run:     run.Exec{Env: []string{"DEBIAN_FRONTEND=noninteractive"}},
		Root:    "/",
		FS:      osinfo.Root(),
		In:      bufio.NewReader(in),
		Out:     out,
		Echo:    echoFor(in),
		Get:     tailscale.HTTPGet,
		Ping:    install.HTTPPing,
		Server:  payload.Server,
		Euid:    os.Geteuid(),
		Arch:    runtime.GOARCH,
		PinEnv:  getenv("SALE_PRANZO_PIN"),
		Version: version,
	}
}

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := install.Run(ctx, deps(os.Stdin, os.Stdout, isTerminal(os.Stdout), os.Getenv)); err != nil {
		fmt.Fprintln(os.Stderr)
		os.Exit(1)
	}
}
