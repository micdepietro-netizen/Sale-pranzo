// Comando sale-pranzo-installer: installa il simulatore in un Debian (ad
// esempio un container LXC di Proxmox). Va lanciato come root.
//
// Commands:
//
//	(none)            install, asking what is needed
//	update            install the latest release, if newer (daily timer)
//	update --request  do what the app asked for (path unit)
//	apply             put this version in place of the installed one
//
// The installed copy, run as sale-pranzo-update, means update.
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
		Self:    self,
		Euid:    os.Geteuid(),
		Arch:    runtime.GOARCH,
		PinEnv:  getenv("SALE_PRANZO_PIN"),
		Version: version,
	}
}

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	d := func() install.Deps { return deps(os.Stdin, os.Stdout, isTerminal(os.Stdout), os.Getenv) }
	err := dispatch(ctx, os.Args, commands{
		install: func(ctx context.Context) error { return install.Run(ctx, d()) },
		apply:   func(ctx context.Context) error { return install.Apply(ctx, d()) },
		update: func(ctx context.Context, requested bool) error {
			u, err := newUpdater()
			if err != nil {
				return err
			}
			return runUpdate(ctx, u, os.Geteuid(), requested)
		},
	})
	if err != nil {
		fmt.Fprintln(os.Stderr, "\n"+err.Error())
		os.Exit(1)
	}
}
