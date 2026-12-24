package serate

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"time"
)

// MaxSaveRetry is the longest wait before a failed save is tried again.
var MaxSaveRetry = 30 * time.Second

type fileFormat struct {
	Serate map[string]*Serata `json:"serate"`
}

// rawFormat is the archive with each evening still encoded.
type rawFormat struct {
	Serate map[string]json.RawMessage `json:"serate"`
}

// decode reads an archive one evening at a time, so that a bad one does not
// take the others with it. bad names those that cannot be read.
func decode(b []byte) (serate map[string]*Serata, bad []string, err error) {
	var f rawFormat
	if err := json.Unmarshal(b, &f); err != nil {
		return nil, nil, err
	}
	if f.Serate == nil {
		return nil, nil, errors.New("nessun elenco di serate")
	}
	serate = map[string]*Serata{}
	for name, raw := range f.Serate {
		var x *Serata
		if err := json.Unmarshal(raw, &x); err != nil || x == nil {
			log.Printf("serata %q illeggibile: %v", name, err)
			bad = append(bad, name)
			continue
		}
		x.Doc.Normalize()
		serate[name] = x
	}
	return serate, bad, nil
}

// Open apre (o crea) l'archivio nella cartella indicata. A file that cannot be
// read is set aside as serate.json.rotto, and the previous copy is used in its
// place. When only some evenings cannot be read, the others are kept and the
// whole file is set aside in the same way.
func Open(dir string) (*Store, error) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	s := &Store{path: filepath.Join(dir, "serate.json"), serate: map[string]*Serata{}, now: time.Now, write: writeSynced,
		delay: SaveDelay, maxRetry: MaxSaveRetry, limit: SaveLimit}
	found, err := s.load(s.path)
	if found || err != nil {
		return s, err
	}
	found, err = s.load(s.path + ".prev")
	if found {
		log.Printf("uso la copia precedente dell'archivio: le modifiche successive mancano")
	}
	return s, err
}

// load takes the evenings of the file at path. found is false when it is not
// there or cannot be read, and then it has been set aside. An error means that
// going on would lose it.
func (s *Store) load(path string) (found bool, err error) {
	b, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return false, nil
	}
	if err != nil {
		// Its bytes cannot be copied: it is moved, so that no save replaces it.
		aside := s.freeName(nil)
		log.Printf("archivio %s illeggibile, lo sposto in %s: %v", path, aside, err)
		return false, os.Rename(path, aside)
	}
	serate, bad, err := decode(b)
	if err != nil {
		log.Printf("archivio %s illeggibile, ne tengo una copia: %v", path, err)
		return false, s.setAside(b)
	}
	s.serate = serate
	if len(bad) > 0 {
		log.Printf("serate illeggibili messe da parte: %d", len(bad))
		return true, s.setAside(b)
	}
	return true, nil
}

// freeName is where to set aside an archive with the content b: a copy kept
// before is never written over. Empty when b is kept already.
func (s *Store) freeName(b []byte) string {
	path := s.path + ".rotto"
	for n := 2; ; n++ {
		if _, err := os.Lstat(path); errors.Is(err, os.ErrNotExist) {
			return path
		}
		if old, err := os.ReadFile(path); b != nil && err == nil && bytes.Equal(old, b) {
			return ""
		}
		path = fmt.Sprintf("%s.rotto.%d", s.path, n)
	}
}

// setAside keeps a copy of an archive that could not be read whole.
func (s *Store) setAside(b []byte) error {
	path := s.freeName(b)
	if path == "" {
		return nil
	}
	log.Printf("copia dell'archivio in %s", path)
	return writeSynced(path, b)
}

// writeSynced writes b in the file at path and waits for it to be on disk.
func writeSynced(path string, b []byte) error {
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o644)
	if err != nil {
		return err
	}
	_, err = f.Write(b)
	if err == nil {
		err = f.Sync()
	}
	return errors.Join(err, f.Close())
}

// replace puts b in the file at path only after writing it aside and finding it
// there as it should be.
func (s *Store) replace(path string, b []byte) error {
	tmp := path + ".tmp"
	if err := s.write(tmp, b); err != nil {
		return err
	}
	back, err := os.ReadFile(tmp)
	if err != nil {
		return err
	}
	if !bytes.Equal(back, b) {
		return fmt.Errorf("%s non contiene quello che è stato scritto", tmp)
	}
	if _, bad, err := decode(back); err != nil || len(bad) > 0 {
		return fmt.Errorf("%s non si rilegge: %d serate, %v", tmp, len(bad), err)
	}
	if err := os.Rename(tmp, path); err != nil {
		return err
	}
	// So that the new name too survives a power cut. Not every system can.
	if dir, err := os.Open(filepath.Dir(path)); err == nil {
		_ = dir.Sync()
		_ = dir.Close()
	}
	return nil
}

// keepPrevious copies the present file aside before it is replaced, unless it
// is not all readable: the copy kept before is then the better one.
func (s *Store) keepPrevious(next []byte) error {
	old, err := os.ReadFile(s.path)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	if _, bad, err := decode(old); err != nil || len(bad) > 0 || bytes.Equal(old, next) {
		return nil
	}
	return s.replace(s.path+".prev", old)
}
