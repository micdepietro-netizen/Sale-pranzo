// Comando sale-pranzo-server: avvia il server del simulatore sale.
//
// Variabili d'ambiente:
//
//	PIN   codice di accesso di 6 cifre (obbligatorio)
//	ADDR  indirizzo di ascolto (predefinito ":80")
//	DATA  cartella dei dati (predefinita "/var/lib/sale-pranzo")
package main

import (
	"errors"
	"log"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/access"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/live"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/serate"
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

func newServer(c config) (*http.Server, error) {
	guard, err := access.NewGuard(c.pin)
	if err != nil {
		return nil, err
	}
	store, err := serate.Open(c.data)
	if err != nil {
		return nil, err
	}
	app := &web.App{Store: store, Hub: live.NewHub(), Guard: guard, Version: version}
	return &http.Server{Addr: c.addr, Handler: app.Routes(), ReadHeaderTimeout: 10 * time.Second}, nil
}

func main() {
	c := loadConfig(os.Getenv)
	srv, err := newServer(c)
	if err != nil {
		log.Fatal(err)
	}
	log.Printf("sale-pranzo %s in ascolto su %s, dati in %s", version, c.addr, c.data)
	if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}
