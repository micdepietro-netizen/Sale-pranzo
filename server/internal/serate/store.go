package serate

import (
	"encoding/json"
	"errors"
	"sort"
	"strings"
	"sync"
	"time"
)

// Serata è una serata salvata.
type Serata struct {
	Name    string `json:"name"`
	SavedAt int64  `json:"savedAt"` // millisecondi Unix dell'ultima modifica
	By      string `json:"by"`      // chi l'ha modificata per ultimo
	Seq     int64  `json:"seq"`     // cresce a ogni modifica
	Doc     Doc    `json:"doc"`
}

// Info riassume una serata per l'elenco.
type Info struct {
	Name    string `json:"name"`
	SavedAt int64  `json:"savedAt"`
	By      string `json:"by"`
	Date    string `json:"date,omitempty"` // day of the evening, when it has one
	Groups  int    `json:"groups"`         // how many reservations
}

// ErrNotFound indica una serata che non esiste.
var ErrNotFound = errors.New("serata non trovata")

// ErrBadName indica un nome vuoto.
var ErrBadName = errors.New("nome della serata mancante")

// SaveDelay is how long a change waits for others to share its write. It is
// counted from the first: changes that keep coming do not postpone it.
var SaveDelay = 20 * time.Millisecond

// Store tiene tutte le serate in memoria e le salva in un file JSON.
type Store struct {
	mu     sync.Mutex
	path   string
	serate map[string]*Serata
	timer  *time.Timer
	now    func() time.Time

	saving sync.Mutex // held while the files are written
	write  func(path string, b []byte) error
	// The write that will carry the changes made from now, and the one under way.
	next, current *round
	failed        bool          // the last write failed: memory is ahead of the file
	retrying      bool          // the timer waits to try again
	wait          time.Duration // before a failed save is tried again
	// SaveDelay, MaxSaveRetry and SaveLimit as they were at the opening.
	delay, maxRetry, limit time.Duration
}

func (x *Serata) info() Info {
	// Anything but a string counts as no date; the page checks what it reads.
	var date string
	_ = json.Unmarshal(x.Doc.Meta["date"], &date)
	return Info{Name: x.Name, SavedAt: x.SavedAt, By: x.By, Date: date, Groups: len(x.Doc.Res)}
}

// List restituisce le serate, dalla modificata più di recente.
func (s *Store) List() []Info {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]Info, 0, len(s.serate))
	for _, x := range s.serate {
		out = append(out, x.info())
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].SavedAt != out[j].SavedAt {
			return out[i].SavedAt > out[j].SavedAt
		}
		return out[i].Name < out[j].Name
	})
	return out
}

// Get restituisce la serata in JSON.
func (s *Store) Get(name string) ([]byte, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	x := s.serate[name]
	if x == nil {
		return nil, ErrNotFound
	}
	return json.Marshal(x)
}

// Put crea la serata o la sostituisce per intero. Con keep=true una serata
// già esistente resta com'è e kept vale true.
func (s *Store) Put(name, by string, doc Doc, keep bool) (seq int64, kept bool, err error) {
	if strings.TrimSpace(name) == "" {
		return 0, false, ErrBadName
	}
	if err := doc.check(); err != nil {
		return 0, false, err
	}
	doc.Normalize()
	s.mu.Lock()
	defer s.mu.Unlock()
	old := s.serate[name]
	if old != nil && keep {
		return old.Seq, true, nil
	}
	seq = 1
	if old != nil {
		seq = old.Seq + 1
	}
	x := &Serata{Name: name, SavedAt: s.now().UnixMilli(), By: by, Seq: seq, Doc: doc}
	if err := accepts(x); err != nil {
		return 0, false, err
	}
	s.serate[name] = x
	s.scheduleSave()
	return seq, false, nil
}

// Apply applica le modifiche a una serata e ne restituisce il nuovo numero di sequenza.
func (s *Store) Apply(name, by string, ops []Op) (int64, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	x := s.serate[name]
	if x == nil {
		return 0, ErrNotFound
	}
	// All or none: checked before the first is applied.
	for _, o := range ops {
		if err := o.check(); err != nil {
			return 0, err
		}
	}
	// On a copy, which takes its place only if it can be read back.
	next := *x
	next.Doc = x.Doc.clone()
	for _, o := range ops {
		next.Doc.Apply(o)
	}
	next.Seq++
	next.SavedAt = s.now().UnixMilli()
	next.By = by
	if err := accepts(&next); err != nil {
		return 0, err
	}
	s.serate[name] = &next
	s.scheduleSave()
	return next.Seq, nil
}

// Delete elimina una serata. Eliminare una serata che non c'è non è un errore.
func (s *Store) Delete(name string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.serate, name)
	s.scheduleSave()
}
