// Package live inoltra in diretta le modifiche a tutti i dispositivi
// collegati e tiene l'elenco di chi è collegato e cosa sta selezionando.
package live

import (
	"encoding/json"
	"sync"
	"time"
)

// Buffer è quanti messaggi un dispositivo può avere in attesa. Oltre questo
// limite i messaggi per quel dispositivo vengono scartati: si riallinea
// ricaricando la serata quando si riconnette.
const Buffer = 64

// PresenceTTL è dopo quanto tempo senza notizie un dispositivo sparisce
// dall'elenco dei collegati.
const PresenceTTL = 90 * time.Second

// Presence descrive un dispositivo collegato.
type Presence struct {
	Client string `json:"client"` // identificativo del dispositivo
	Name   string `json:"name"`   // nome della persona
	Device string `json:"device"` // nome del dispositivo
	Serata string `json:"serata"` // serata aperta
	Sel    string `json:"sel"`    // tavolo selezionato
	At     int64  `json:"at"`     // ultimo aggiornamento, millisecondi Unix
}

// Hub tiene le iscrizioni ai messaggi e l'elenco dei collegati.
type Hub struct {
	mu       sync.Mutex
	subs     map[chan []byte]string // canale → dispositivo
	presence map[string]*Presence
	now      func() time.Time
}

// NewHub crea un hub vuoto.
func NewHub() *Hub {
	return &Hub{subs: map[chan []byte]string{}, presence: map[string]*Presence{}, now: time.Now}
}

// Subscribe iscrive un dispositivo e restituisce il canale dei suoi messaggi.
func (h *Hub) Subscribe(client string) chan []byte {
	ch := make(chan []byte, Buffer)
	h.mu.Lock()
	h.subs[ch] = client
	h.mu.Unlock()
	return ch
}

// Unsubscribe toglie un'iscrizione. Se il dispositivo non ha altre
// iscrizioni aperte, sparisce dai collegati e gli altri vengono avvisati.
func (h *Hub) Unsubscribe(ch chan []byte) {
	h.mu.Lock()
	client := h.subs[ch]
	delete(h.subs, ch)
	stillOpen := false
	for _, c := range h.subs {
		if c == client {
			stillOpen = true
			break
		}
	}
	if !stillOpen {
		delete(h.presence, client)
	}
	h.mu.Unlock()
	if !stillOpen {
		h.BroadcastPresence()
	}
}

// Broadcast invia un messaggio a tutti gli iscritti, senza mai bloccarsi.
func (h *Hub) Broadcast(msg any) {
	b, err := json.Marshal(msg)
	if err != nil {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for ch := range h.subs {
		select {
		case ch <- b:
		default:
		}
	}
}

// SetPresence registra o aggiorna un dispositivo collegato e avvisa tutti.
func (h *Hub) SetPresence(p Presence) {
	p.At = h.now().UnixMilli()
	h.mu.Lock()
	h.presence[p.Client] = &p
	h.mu.Unlock()
	h.BroadcastPresence()
}

// PresenceList restituisce i dispositivi collegati, togliendo quelli scaduti.
func (h *Hub) PresenceList() []Presence {
	h.mu.Lock()
	defer h.mu.Unlock()
	now := h.now().UnixMilli()
	out := []Presence{}
	for k, p := range h.presence {
		if now-p.At > PresenceTTL.Milliseconds() {
			delete(h.presence, k)
			continue
		}
		out = append(out, *p)
	}
	return out
}

// PresenceMessage è il messaggio con l'elenco dei collegati.
func (h *Hub) PresenceMessage() map[string]any {
	return map[string]any{"type": "presence", "list": h.PresenceList()}
}

// BroadcastPresence invia a tutti l'elenco dei collegati.
func (h *Hub) BroadcastPresence() { h.Broadcast(h.PresenceMessage()) }
