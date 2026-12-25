package web

import (
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/update"
)

// UpdateFiles are the files through which the server and the updater talk. The
// server can only ask to check or to install: it chooses no version and no
// address.
type UpdateFiles struct {
	Request string // left for the updater
	Status  string // written by the updater
	Enabled string // exists while the automatic updates are installed
}

const (
	checkEvery = time.Minute
	// staleAfter is beyond the time limit of the updater: an older work in
	// progress was interrupted.
	staleAfter = 30 * time.Minute
)

func (a *App) clock() time.Time {
	if a.now != nil {
		return a.now()
	}
	return time.Now()
}

// updates answers 503 and returns false when there are no automatic updates.
func (a *App) updates(w http.ResponseWriter) bool {
	if _, err := os.Lstat(a.Updates.Enabled); err != nil {
		writeError(w, http.StatusServiceUnavailable, "Sul server non ci sono gli aggiornamenti automatici.")
		return false
	}
	return true
}

// status reads what the updater wrote, nil if it never did.
func (a *App) status() *update.Status {
	s, err := update.ReadStatus(a.Updates.Status)
	if err != nil {
		if !os.IsNotExist(err) {
			log.Printf("update state unreadable: %v", err)
		}
		return nil
	}
	if inProgress(&s) && a.clock().Sub(time.UnixMilli(s.At)) > staleAfter {
		s.State, s.Error = update.Failed, "Aggiornamento interrotto."
	}
	return &s
}

func inProgress(s *update.Status) bool {
	return s != nil && (s.State == update.Checking || s.State == update.Installing)
}

func (a *App) updateState(w http.ResponseWriter, _ *http.Request) {
	if !a.updates(w) {
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"version": a.Version, "status": a.status()})
}

func (a *App) askUpdate(w http.ResponseWriter, r *http.Request) {
	if !a.updates(w) {
		return
	}
	var in struct {
		Action update.Mode `json:"action"`
	}
	if err := readJSON(r, &in); err != nil || in.Action != update.Check && in.Action != update.Install {
		writeError(w, http.StatusBadRequest, "Richiesta non valida.")
		return
	}
	a.updateMu.Lock()
	defer a.updateMu.Unlock()
	if inProgress(a.status()) {
		writeError(w, http.StatusConflict, "Un aggiornamento è già in corso.")
		return
	}
	now := a.clock()
	if left := checkEvery - now.Sub(a.lastCheck); in.Action == update.Check && left > 0 {
		// Whole seconds, rounded up: the page counts them down.
		w.Header().Set("Retry-After", strconv.Itoa(int((left+time.Second-1)/time.Second)))
		writeError(w, http.StatusTooManyRequests, "Controllo appena chiesto: riprova tra un minuto.")
		return
	}
	if err := a.leaveRequest(in.Action); err != nil {
		log.Printf("update request not written: %v", err)
		writeError(w, http.StatusInternalServerError, "Non riesco a chiedere l'aggiornamento.")
		return
	}
	if in.Action == update.Check {
		a.lastCheck = now
	}
	writeJSON(w, http.StatusAccepted, map[string]any{"ok": true})
}

// leaveRequest writes the request whole, by rename. A check does not replace
// an install that is still waiting, which includes it.
func (a *App) leaveRequest(action update.Mode) error {
	if b, err := os.ReadFile(a.Updates.Request); err == nil && action == update.Check && strings.TrimSpace(string(b)) == string(update.Install) {
		return nil
	}
	f, err := os.CreateTemp(filepath.Dir(a.Updates.Request), ".request-*")
	if err != nil {
		return err
	}
	defer func() {
		_ = f.Close()
		_ = os.Remove(f.Name()) // nothing left to remove after the rename
	}()
	if _, err := f.WriteString(string(action)); err != nil {
		return err
	}
	if err := f.Chmod(0o644); err != nil {
		return err
	}
	return os.Rename(f.Name(), a.Updates.Request)
}
