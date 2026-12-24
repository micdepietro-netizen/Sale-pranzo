package web

import (
	"net/http"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/access"
)

// pinFrom legge il codice dall'intestazione X-Pin o, per gli aggiornamenti
// in diretta che non possono inviare intestazioni, dal parametro pin.
func pinFrom(r *http.Request) string {
	if p := r.Header.Get("X-Pin"); p != "" {
		return p
	}
	return r.URL.Query().Get("pin")
}

// checkPin risponde con l'errore giusto e restituisce false se il codice non va.
func (a *App) checkPin(w http.ResponseWriter, r *http.Request, pin string) bool {
	switch a.Guard.Check(r, pin) {
	case access.OK:
		return true
	case access.Blocked:
		writeError(w, http.StatusTooManyRequests, "Troppi tentativi sbagliati: riprova tra 15 minuti.")
	default:
		writeError(w, http.StatusUnauthorized, "Codice di accesso sbagliato.")
	}
	return false
}

// requirePin lascia passare solo le richieste con il codice giusto.
func (a *App) requirePin(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if a.checkPin(w, r, pinFrom(r)) {
			next(w, r)
		}
	}
}

// ping dice che il server è il simulatore e risponde; non serve il codice.
func (a *App) ping(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "app": "sale-pranzo", "version": a.Version, "format": DataFormat})
}

// auth controlla il codice inserito nella configurazione dell'app.
func (a *App) auth(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Pin string `json:"pin"`
	}
	_ = readJSON(r, &in)
	if a.checkPin(w, r, in.Pin) && checkFormat(w, r) {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "version": a.Version})
	}
}
