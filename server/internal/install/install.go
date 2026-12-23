// Package install esegue l'installazione del simulatore in un Debian (ad
// esempio un container LXC di Proxmox), una fase alla volta.
package install

import (
	"bufio"
	"context"
	"errors"
	"io"
	"io/fs"
	"net/http"
	"time"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/prompt"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/run"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/tailscale"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/ui"
)

// Deps è tutto ciò con cui l'installer parla con il sistema: in produzione
// il sistema vero, nei test dei sostituti.
type Deps struct {
	UI      *ui.UI
	Run     run.Runner
	Root    string        // radice del sistema in cui scrivere i file, "/" in produzione
	FS      fs.FS         // file system da cui leggere le informazioni del sistema
	In      *bufio.Reader // risposte dell'operatore
	Out     io.Writer     // domande all'operatore
	Echo    prompt.Echo   // nasconde il codice mentre lo si digita
	Get     tailscale.Get // scarica i file del repository Tailscale
	Ping    func(ctx context.Context, url string) error
	Server  func() ([]byte, error) // programma del server da installare
	Self    func() ([]byte, error) // this installer, copied to do the updates
	Euid    int                    // utente effettivo: serve root (0)
	Arch    string                 // architettura dell'installer
	PinEnv  string                 // codice passato con la variabile SALE_PRANZO_PIN, se c'è
	Version string
}

// state passa i risultati da una fase all'altra.
type state struct {
	codename  string // versione di Debian, per il repository di Tailscale
	userspace bool
	server    []byte
	pin       string
	ip        string
}

type phase struct {
	title string
	run   func(ctx context.Context, d *Deps, s *state) error
}

var phases = []phase{
	{"Controlli", checks},
	{"Codice di accesso", accessCode},
	{"Tailscale", tailscalePhase},
	{"Server", serverPhase},
	{"Pronto", done},
}

// ErrStopped indica che l'installazione si è fermata a una fase non riuscita.
var ErrStopped = errors.New("installazione interrotta")

// Run esegue tutte le fasi e si ferma alla prima che non riesce.
func Run(ctx context.Context, d Deps) error {
	d.UI.Title("Simulatore sale · installazione", d.Version)
	titles := make([]string, len(phases))
	for i, p := range phases {
		titles[i] = p.title
	}
	d.UI.Plan(titles)
	s := &state{}
	for i, p := range phases {
		d.UI.Phase(i+1, len(phases), p.title)
		if err := p.run(ctx, &d, s); err != nil {
			d.UI.Error("Installazione interrotta: " + p.title)
			return errors.Join(ErrStopped, err)
		}
	}
	return nil
}

// HTTPPing controlla che un indirizzo risponda 200, riprovando per un po'.
func HTTPPing(ctx context.Context, url string) error {
	var last error
	for i := 0; i < 30; i++ {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
		if err != nil {
			return err
		}
		res, err := http.DefaultClient.Do(req)
		if err == nil {
			_ = res.Body.Close()
			if res.StatusCode == http.StatusOK {
				return nil
			}
			err = errors.New(res.Status)
		}
		last = err
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(500 * time.Millisecond):
		}
	}
	return last
}
