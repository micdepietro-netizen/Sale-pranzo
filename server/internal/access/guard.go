// Package access controlla il codice di accesso di 6 cifre e blocca per un
// po' gli indirizzi che sbagliano troppe volte.
package access

import (
	"crypto/subtle"
	"errors"
	"net"
	"net/http"
	"sync"
	"time"
)

// MaxFails è il numero di tentativi sbagliati dopo cui un indirizzo viene bloccato.
const MaxFails = 10

// Window è il periodo in cui si contano i tentativi sbagliati e dura il blocco.
const Window = 15 * time.Minute

// Result è l'esito di un controllo del codice.
type Result int

const (
	OK      Result = iota // codice giusto
	Wrong                 // codice sbagliato
	Blocked               // troppi tentativi sbagliati da questo indirizzo
)

// ErrBadPin indica un codice che non è fatto di 6 cifre.
var ErrBadPin = errors.New("il codice di accesso deve essere di 6 cifre")

// ValidPin dice se il codice è fatto di esattamente 6 cifre.
func ValidPin(pin string) bool {
	if len(pin) != 6 {
		return false
	}
	for _, c := range pin {
		if c < '0' || c > '9' {
			return false
		}
	}
	return true
}

// Guard controlla il codice e tiene il conto dei tentativi sbagliati per indirizzo.
type Guard struct {
	mu    sync.Mutex
	pin   string
	fails map[string][]time.Time
	now   func() time.Time
}

// NewGuard prepara il controllo per il codice indicato.
func NewGuard(pin string) (*Guard, error) {
	if !ValidPin(pin) {
		return nil, ErrBadPin
	}
	return &Guard{pin: pin, fails: map[string][]time.Time{}, now: time.Now}, nil
}

// ClientIP restituisce l'indirizzo di chi fa la richiesta, senza la porta.
func ClientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

// Check controlla il codice inviato da una richiesta. Un codice giusto
// azzera il conto dei tentativi sbagliati di quell'indirizzo.
func (g *Guard) Check(r *http.Request, pin string) Result {
	ip := ClientIP(r)
	g.mu.Lock()
	defer g.mu.Unlock()
	now := g.now()
	recent := g.fails[ip][:0]
	for _, at := range g.fails[ip] {
		if now.Sub(at) < Window {
			recent = append(recent, at)
		}
	}
	if len(recent) >= MaxFails {
		g.fails[ip] = recent
		return Blocked
	}
	if subtle.ConstantTimeCompare([]byte(pin), []byte(g.pin)) == 1 {
		delete(g.fails, ip)
		return OK
	}
	g.fails[ip] = append(recent, now)
	return Wrong
}
