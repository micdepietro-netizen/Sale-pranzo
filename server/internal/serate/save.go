package serate

import (
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"time"
)

// When a change is written, and what the request that made it is told.

// SaveLimit is how long a request waits for its write: less than the 10 seconds
// after which a page gives up.
var SaveLimit = 8 * time.Second

// ErrSlow is a write that has not ended within SaveLimit.
var ErrSlow = errors.New("salvataggio troppo lento")

// round is one write of the archive, waited for by the requests it carries.
type round struct {
	done chan struct{}
	err  error
}

func newRound() *round { return &round{done: make(chan struct{})} }

// scheduleSave va chiamata con il lock preso. The timer is armed once for all
// the changes that wait; only the wait after a failure is cut short.
func (s *Store) scheduleSave() {
	if s.next == nil {
		s.next = newRound()
	}
	if s.timer == nil || s.retrying {
		s.saveAfter(s.delay, false)
	}
}

func (s *Store) saveAfter(delay time.Duration, retry bool) {
	if s.timer != nil {
		s.timer.Stop()
	}
	s.retrying = retry
	s.timer = time.AfterFunc(delay, func() { _ = s.Flush() })
}

// Saved waits until what was done before the call is in the file.
func (s *Store) Saved() error {
	s.mu.Lock()
	r := s.next
	if r == nil {
		r = s.current
	}
	if r == nil && s.failed {
		s.scheduleSave()
		r = s.next
	}
	s.mu.Unlock()
	if r == nil {
		return nil
	}
	select {
	case <-r.done:
		return r.err
	case <-time.After(s.limit):
		return ErrSlow
	}
}

// Flush scrive subito l'archivio su disco, in modo atomico. A write that fails
// leaves the file as it is and is tried again later.
func (s *Store) Flush() error {
	// One at a time, or two would write the same files.
	s.saving.Lock()
	defer s.saving.Unlock()

	s.mu.Lock()
	r := s.next
	if r == nil {
		r = newRound()
	}
	s.next, s.current = nil, r
	if s.timer != nil {
		s.timer.Stop()
		s.timer = nil
	}
	b, err := json.Marshal(fileFormat{s.serate})
	s.mu.Unlock()

	if err == nil {
		err = s.writeArchive(b)
	}
	r.err = err

	s.mu.Lock()
	defer s.mu.Unlock()
	s.current, s.failed = nil, err != nil
	switch {
	case err == nil:
		s.wait = 0
	case s.next == nil:
		// With changes waiting, a write is due already.
		s.wait = min(max(2*s.wait, s.delay), s.maxRetry)
		log.Printf("salvataggio non riuscito, riprovo tra %v: %v", s.wait, err)
		s.saveAfter(s.wait, true)
	default:
		log.Printf("salvataggio non riuscito: %v", err)
	}
	close(r.done)
	return err
}

// writeArchive replaces the file with b, keeping the present one aside.
func (s *Store) writeArchive(b []byte) error {
	if err := s.keepPrevious(b); err != nil {
		return fmt.Errorf("copia precedente: %w", err)
	}
	return s.replace(s.path, b)
}
