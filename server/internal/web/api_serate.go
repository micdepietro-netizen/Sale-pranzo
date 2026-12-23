package web

import (
	"errors"
	"net/http"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/serate"
)

func (a *App) list(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, a.Store.List())
}

func (a *App) getSerata(w http.ResponseWriter, r *http.Request) {
	b, err := a.Store.Get(r.URL.Query().Get("name"))
	if err != nil {
		writeError(w, http.StatusNotFound, "Serata non trovata.")
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(b)
}

// putSerata crea una serata o la sostituisce per intero.
func (a *App) putSerata(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name   string     `json:"name"`
		By     string     `json:"by"`
		Client string     `json:"client"`
		Doc    serate.Doc `json:"doc"`
		Keep   bool       `json:"keep"` // se esiste già, lasciala com'è
	}
	if err := readJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "Dati non validi.")
		return
	}
	seq, kept, err := a.Store.Put(in.Name, in.By, in.Doc, in.Keep)
	if errors.Is(err, serate.ErrBadName) {
		writeError(w, http.StatusBadRequest, "Manca il nome della serata.")
		return
	}
	if !kept {
		a.Hub.Broadcast(map[string]any{"type": "replace", "name": in.Name, "seq": seq, "from": in.Client})
		a.Hub.Broadcast(map[string]any{"type": "list", "list": a.Store.List()})
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "seq": seq, "kept": kept})
}

func (a *App) deleteSerata(w http.ResponseWriter, r *http.Request) {
	name := r.URL.Query().Get("name")
	a.Store.Delete(name)
	a.Hub.Broadcast(map[string]any{"type": "deleted", "name": name})
	a.Hub.Broadcast(map[string]any{"type": "list", "list": a.Store.List()})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// applyOps applica le modifiche di un dispositivo e le inoltra agli altri.
func (a *App) applyOps(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name   string      `json:"name"`
		Client string      `json:"client"`
		By     string      `json:"by"`
		Ops    []serate.Op `json:"ops"`
	}
	if err := readJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "Dati non validi.")
		return
	}
	seq, err := a.Store.Apply(in.Name, in.By, in.Ops)
	if err != nil {
		writeError(w, http.StatusNotFound, "Serata non trovata.")
		return
	}
	a.Hub.Broadcast(map[string]any{"type": "ops", "name": in.Name, "seq": seq, "ops": in.Ops, "from": in.Client})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "seq": seq})
}
