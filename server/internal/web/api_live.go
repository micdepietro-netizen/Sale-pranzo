package web

import (
	"encoding/json"
	"net/http"
	"time"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/live"
)

// KeepAlive è ogni quanto si manda un segnale sul canale degli
// aggiornamenti, perché reti e proxy non lo chiudano per inattività.
var KeepAlive = 20 * time.Second

// events tiene aperto il canale degli aggiornamenti in diretta (Server-Sent
// Events). Al collegamento manda l'elenco delle serate e dei collegati.
func (a *App) events(w http.ResponseWriter, r *http.Request) {
	rc := http.NewResponseController(w)
	h := w.Header()
	h.Set("Content-Type", "text/event-stream")
	h.Set("Cache-Control", "no-store")
	h.Set("X-Accel-Buffering", "no")

	ch := a.Hub.Subscribe(r.URL.Query().Get("client"))
	defer a.Hub.Unsubscribe(ch)

	send := func(b []byte) bool {
		if _, err := w.Write([]byte("data: " + string(b) + "\n\n")); err != nil {
			return false
		}
		return rc.Flush() == nil
	}
	hello, _ := json.Marshal(map[string]any{"type": "hello", "list": a.Store.List(), "version": a.Version})
	presence, _ := json.Marshal(a.Hub.PresenceMessage())
	if !send(hello) || !send(presence) {
		return
	}

	tick := time.NewTicker(KeepAlive)
	defer tick.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case b := <-ch:
			if !send(b) {
				return
			}
		case <-tick.C:
			if _, err := w.Write([]byte(": ping\n\n")); err != nil || rc.Flush() != nil {
				return
			}
		}
	}
}

// presence registra chi è collegato e cosa ha selezionato.
func (a *App) presence(w http.ResponseWriter, r *http.Request) {
	var p live.Presence
	if err := readJSON(r, &p); err != nil || p.Client == "" {
		writeError(w, http.StatusBadRequest, "Dati non validi.")
		return
	}
	a.Hub.SetPresence(p)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}
