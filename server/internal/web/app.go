// Package web espone le pagine e le API HTTP del server.
package web

import (
	"io/fs"
	"net/http"
	"sync"
	"time"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/access"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/live"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/serate"
)

// App raccoglie ciò che serve alle rotte.
type App struct {
	Store   *serate.Store
	Hub     *live.Hub
	Guard   *access.Guard
	Version string
	Files   fs.FS // file delle pagine; se nil, quelli inclusi nel programma
	Updates UpdateFiles

	now       func() time.Time // nil means time.Now
	updateMu  sync.Mutex
	lastCheck time.Time // when the last check was asked
}

// Routes restituisce il gestore HTTP con tutte le rotte.
func (a *App) Routes() http.Handler {
	mux := http.NewServeMux()

	mux.HandleFunc("GET /{$}", a.landing)
	mux.HandleFunc("GET /app", a.appPage)
	mux.HandleFunc("GET /simulatore-sale.apk", a.apk)

	mux.HandleFunc("OPTIONS /api/", preflight)
	mux.HandleFunc("GET /api/ping", a.ping)
	mux.HandleFunc("POST /api/auth", a.auth)

	mux.HandleFunc("GET /api/list", a.requireCurrent(a.list))
	mux.HandleFunc("GET /api/serata", a.requireCurrent(a.getSerata))
	mux.HandleFunc("POST /api/serata", a.requireCurrent(a.putSerata))
	mux.HandleFunc("DELETE /api/serata", a.requireCurrent(a.deleteSerata))
	mux.HandleFunc("POST /api/ops", a.requireCurrent(a.applyOps))

	mux.HandleFunc("GET /api/events", a.requireCurrent(a.events))
	mux.HandleFunc("POST /api/presence", a.requireCurrent(a.presence))

	mux.HandleFunc("GET /api/update", a.requirePin(a.updateState))
	mux.HandleFunc("POST /api/update", a.requirePin(a.askUpdate))

	return withCORS(mux)
}
