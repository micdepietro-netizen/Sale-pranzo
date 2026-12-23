// Comando sale-pranzo-server: avvia il server del simulatore sale.
//
// Variabili d'ambiente:
//
//	PIN   codice di accesso di 6 cifre (obbligatorio)
//	ADDR  indirizzo di ascolto (predefinito ":80")
//	DATA  cartella dei dati (predefinita "/var/lib/sale-pranzo")
package main

import (
	"context"
	"errors"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/access"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/service"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/live"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/serate"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/update"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/web"
)

// version viene impostata dal flusso di release.
var version = "dev"

type config struct {
	pin, addr, data string
}

func loadConfig(getenv func(string) string) config {
	or := func(k, def string) string {
		if v := strings.TrimSpace(getenv(k)); v != "" {
			return v
		}
		return def
	}
	return config{pin: strings.TrimSpace(getenv("PIN")), addr: or("ADDR", ":80"), data: or("DATA", "/var/lib/sale-pranzo")}
}

// ShutdownWait è quanto si aspetta che le richieste in corso finiscano prima
// di chiudere; i canali degli aggiornamenti non finiscono mai da soli.
var ShutdownWait = 2 * time.Second

type server struct {
	http  *http.Server
	store *serate.Store
}

// updateFiles are the files shared with the updater installed by the installer.
func updateFiles(data string) web.UpdateFiles {
	return web.UpdateFiles{
		Request: filepath.Join(data, update.RequestName),
		Status:  "/" + update.StatusPath,
		Enabled: "/" + service.WatchEnabledPath,
	}
}

func newServer(c config) (*server, error) {
	guard, err := access.NewGuard(c.pin)
	if err != nil {
		return nil, err
	}
	store, err := serate.Open(c.data)
	if err != nil {
		return nil, err
	}
	app := &web.App{Store: store, Hub: live.NewHub(), Guard: guard, Version: version, Updates: updateFiles(c.data)}
	h := &http.Server{Addr: c.addr, Handler: app.Routes(), ReadHeaderTimeout: 10 * time.Second}
	return &server{http: h, store: store}, nil
}

// run serve finché ctx non viene chiuso, poi chiude i collegamenti e scrive
// su disco le ultime modifiche. ready riceve l'indirizzo di ascolto.
func run(ctx context.Context, c config, ready func(addr string)) error {
	srv, err := newServer(c)
	if err != nil {
		return err
	}
	ln, err := net.Listen("tcp", c.addr)
	if err != nil {
		return err
	}
	ready(ln.Addr().String())
	served := make(chan error, 1)
	go func() { served <- srv.http.Serve(ln) }()
	select {
	case err = <-served:
	case <-ctx.Done():
		wait, cancel := context.WithTimeout(context.Background(), ShutdownWait)
		if srv.http.Shutdown(wait) != nil {
			_ = srv.http.Close()
		}
		cancel()
		err = <-served
	}
	if flushErr := srv.store.Flush(); flushErr != nil {
		return flushErr
	}
	if errors.Is(err, http.ErrServerClosed) {
		return nil
	}
	return err
}

func main() {
	c := loadConfig(os.Getenv)
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	err := run(ctx, c, func(addr string) {
		log.Printf("sale-pranzo %s in ascolto su %s, dati in %s", version, addr, c.data)
	})
	if err != nil {
		log.Fatal(err)
	}
}
