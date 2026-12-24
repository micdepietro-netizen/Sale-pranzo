package serate

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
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
}

// ErrNotFound indica una serata che non esiste.
var ErrNotFound = errors.New("serata non trovata")

// ErrBadName indica un nome vuoto.
var ErrBadName = errors.New("nome della serata mancante")

// SaveDelay è il ritardo con cui le modifiche vengono scritte su disco,
// così una raffica di modifiche produce una sola scrittura.
var SaveDelay = 400 * time.Millisecond

// Store tiene tutte le serate in memoria e le salva in un file JSON.
type Store struct {
	mu     sync.Mutex
	path   string
	serate map[string]*Serata
	timer  *time.Timer
	now    func() time.Time
}

type fileFormat struct {
	Serate map[string]*Serata `json:"serate"`
}

// Open apre (o crea) l'archivio nella cartella indicata. Un file illeggibile
// viene messo da parte come serate.json.rotto e si riparte da vuoto. When only
// some evenings cannot be read, the others are kept and the whole file is set
// aside in the same way.
func Open(dir string) (*Store, error) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	s := &Store{path: filepath.Join(dir, "serate.json"), serate: map[string]*Serata{}, now: time.Now}
	b, err := os.ReadFile(s.path)
	if err != nil {
		return s, nil
	}
	var f struct {
		Serate map[string]json.RawMessage `json:"serate"`
	}
	if err := json.Unmarshal(b, &f); err != nil {
		log.Printf("archivio illeggibile, ne tengo una copia: %v", err)
		if err := s.setAside(b); err != nil {
			return nil, err
		}
		return s, nil
	}
	// One evening at a time: a bad one does not take the others with it.
	var bad []string
	for name, raw := range f.Serate {
		var x *Serata
		if err := json.Unmarshal(raw, &x); err != nil || x == nil {
			log.Printf("serata %q illeggibile: %v", name, err)
			bad = append(bad, name)
			continue
		}
		x.Doc.Normalize()
		s.serate[name] = x
	}
	if len(bad) > 0 {
		log.Printf("serate illeggibili messe da parte: %d, ne tengo una copia dell'archivio", len(bad))
		if err := s.setAside(b); err != nil {
			return nil, err
		}
	}
	return s, nil
}

// setAside keeps a copy of an archive that could not be read whole. A copy
// kept before is never written over.
func (s *Store) setAside(b []byte) error {
	path := s.path + ".rotto"
	for n := 2; ; n++ {
		old, err := os.ReadFile(path)
		if errors.Is(err, os.ErrNotExist) {
			break
		}
		if err == nil && bytes.Equal(old, b) {
			return nil
		}
		if err != nil {
			return err
		}
		path = fmt.Sprintf("%s.rotto.%d", s.path, n)
	}
	log.Printf("copia dell'archivio in %s", path)
	return os.WriteFile(path, b, 0o644)
}

// List restituisce le serate, dalla modificata più di recente.
func (s *Store) List() []Info {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]Info, 0, len(s.serate))
	for _, x := range s.serate {
		out = append(out, Info{x.Name, x.SavedAt, x.By})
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
	s.serate[name] = &Serata{Name: name, SavedAt: s.now().UnixMilli(), By: by, Seq: seq, Doc: doc}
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
	for _, o := range ops {
		x.Doc.Apply(o)
	}
	x.Seq++
	x.SavedAt = s.now().UnixMilli()
	x.By = by
	s.scheduleSave()
	return x.Seq, nil
}

// Delete elimina una serata. Eliminare una serata che non c'è non è un errore.
func (s *Store) Delete(name string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.serate, name)
	s.scheduleSave()
}

// scheduleSave va chiamata con il lock preso.
func (s *Store) scheduleSave() {
	if s.timer != nil {
		s.timer.Stop()
	}
	s.timer = time.AfterFunc(SaveDelay, func() {
		if err := s.Flush(); err != nil {
			log.Printf("salvataggio non riuscito: %v", err)
		}
	})
}

// Flush scrive subito l'archivio su disco, in modo atomico.
func (s *Store) Flush() error {
	s.mu.Lock()
	b, err := json.Marshal(fileFormat{Serate: s.serate})
	s.mu.Unlock()
	if err != nil {
		return err
	}
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, b, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, s.path)
}
