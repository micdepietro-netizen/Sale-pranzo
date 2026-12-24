package serate

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"
)

func put(t *testing.T, s *Store, name string) {
	t.Helper()
	if _, _, err := s.Put(name, "a", Doc{}, false); err != nil {
		t.Fatal(err)
	}
}

// saved is a store with the evenings "one" and "two" saved one after the other,
// so that the previous copy has "one" only.
func saved(t *testing.T) (string, *Store) {
	t.Helper()
	dir := t.TempDir()
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"one", "two"} {
		put(t, s, name)
		if err := s.Flush(); err != nil {
			t.Fatal(err)
		}
	}
	return dir, s
}

// has checks which evenings a start on dir finds.
func has(t *testing.T, dir string, want ...string) {
	t.Helper()
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(s.List()) != len(want) {
		t.Fatalf("after a restart: %v, want %v", s.List(), want)
	}
	for _, name := range want {
		if _, err := s.Get(name); err != nil {
			t.Errorf("after a restart, %s: %v", name, err)
		}
	}
}

func read(t *testing.T, path string) string {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// setWrite changes how s writes, while no save is under way.
func setWrite(s *Store, write func(string, []byte) error) {
	s.saving.Lock()
	defer s.saving.Unlock()
	s.write = write
}

var errFull = errors.New("no space left on device")

func TestAFailedWriteLeavesThePresentFile(t *testing.T) {
	cases := map[string]func(path string, b []byte) error{
		"disk full": func(path string, b []byte) error {
			_ = os.WriteFile(path, b[:len(b)/2], 0o644)
			return errFull
		},
		// Said to be written, and it is not all there: only reading it back tells.
		"cut short": func(path string, b []byte) error { return os.WriteFile(path, b[:len(b)-3], 0o644) },
		"not the same": func(path string, _ []byte) error {
			return os.WriteFile(path, []byte(`{"serate":{}}`), 0o644)
		},
	}
	for name, write := range cases {
		t.Run(name, func(t *testing.T) {
			dir, s := saved(t)
			path := filepath.Join(dir, "serate.json")
			before, previous := read(t, path), read(t, path+".prev")
			setWrite(s, write)
			put(t, s, "three")
			if err := s.Flush(); err == nil {
				t.Fatal("no error")
			}
			if read(t, path) != before || read(t, path+".prev") != previous {
				t.Fatal("a file was touched")
			}
			has(t, dir, "one", "two")
		})
	}
}

func TestAFailedSaveIsTriedAgain(t *testing.T) {
	delay := SaveDelay
	SaveDelay = 5 * time.Millisecond
	defer func() { SaveDelay = delay }()
	dir, s := saved(t)
	failures := 3
	done := make(chan struct{})
	var once sync.Once
	setWrite(s, func(path string, b []byte) error {
		if failures > 0 {
			failures--
			return errFull
		}
		err := writeSynced(path, b)
		if filepath.Base(path) == "serate.json.tmp" {
			once.Do(func() { close(done) })
		}
		return err
	})
	put(t, s, "three")
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("not saved")
	}
	// The rename follows the write.
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	has(t, dir, "one", "two", "three")
}

func TestAFileThatCannotBeReadGivesWayToThePreviousCopy(t *testing.T) {
	cases := map[string]func(path, content string) error{
		"cut in half": func(path, content string) error {
			return os.WriteFile(path, []byte(content[:len(content)/2]), 0o644)
		},
		"empty":   func(path, _ string) error { return os.WriteFile(path, nil, 0o644) },
		"missing": func(path, _ string) error { return os.Remove(path) },
		"a folder": func(path, _ string) error {
			if err := os.Remove(path); err != nil {
				return err
			}
			return os.Mkdir(path, 0o755)
		},
	}
	for name, spoil := range cases {
		t.Run(name, func(t *testing.T) {
			dir, _ := saved(t)
			path := filepath.Join(dir, "serate.json")
			previous := read(t, path+".prev")
			if err := spoil(path, read(t, path)); err != nil {
				t.Fatal(err)
			}
			has(t, dir, "one")
			// The next save does not put the bad file in the place of the good copy.
			s, err := Open(dir)
			if err != nil {
				t.Fatal(err)
			}
			put(t, s, "three")
			if err := s.Flush(); err != nil {
				t.Fatal(err)
			}
			if read(t, path+".prev") != previous {
				t.Fatal("the previous copy was written over")
			}
			has(t, dir, "one", "three")
		})
	}
}

func TestAFileWithABrokenEveningDoesNotBecomeThePreviousCopy(t *testing.T) {
	dir, _ := saved(t)
	path := filepath.Join(dir, "serate.json")
	previous := read(t, path+".prev")
	if err := os.WriteFile(path, []byte(`{"serate":{"one":{"name":"one","doc":{}},"bad":7}}`), 0o644); err != nil {
		t.Fatal(err)
	}
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	put(t, s, "three")
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	if read(t, path+".prev") != previous {
		t.Fatal("the previous copy was written over")
	}
	has(t, dir, "one", "three")
}

func TestMalformedOperationsChangeNothing(t *testing.T) {
	bad := []string{
		`{"k":"t","id":"a","v":3}`, `{"k":"t","id":"a","v":[]}`, `{"k":"t","v":{}}`,
		`{"k":"r","id":"1","v":"x"}`, `{"k":"r","v":{}}`,
		`{"k":"ro","v":{}}`, `{"k":"ro","v":[1]}`, `{"k":"ro","v":[null]}`, `{"k":"ro","v":null}`,
		`{"k":"z","v":{}}`, `{"k":"z","v":"x"}`, `{"k":"z"}`,
		`{"k":"m","v":{"doors":true}}`, `{"k":"m","id":"doors"}`,
		`{"k":"mf","v":[]}`, `{"k":"mf","v":null}`,
		`{"k":"nope","v":1}`, `{}`,
	}
	dir, s := saved(t)
	before, _ := s.Get("one")
	for _, text := range bad {
		var o Op
		if err := json.Unmarshal([]byte(text), &o); err != nil {
			t.Fatal(err)
		}
		good := Op{K: "t", ID: "z", V: json.RawMessage(`{"x":1}`)}
		if _, err := s.Apply("one", "b", []Op{good, o}); !errors.Is(err, ErrMalformed) {
			t.Errorf("%s: %v", text, err)
		}
	}
	if after, _ := s.Get("one"); string(after) != string(before) {
		t.Fatalf("changed: %s", after)
	}
	has(t, dir, "one", "two")
}

func TestMalformedEveningsAreRefused(t *testing.T) {
	bad := []string{
		``, `null`, `[]`, `"x"`, `{"t":[]}`, `{"t":{"a":1}}`, `{"t":{"a":null}}`, `{"r":{"1":"x"}}`,
		`{"ro":{}}`, `{"ro":[1]}`, `{"ro":[null]}`, `{"z":{}}`, `{"m":[]}`, `{"m":"x"}`,
	}
	for _, text := range bad {
		if _, err := ParseDoc(json.RawMessage(text)); !errors.Is(err, ErrMalformed) {
			t.Errorf("%s: %v", text, err)
		}
	}
	for _, text := range []string{`{}`, `{"t":{"a":{}},"r":null,"ro":["1"],"z":[[1,2]],"m":null}`} {
		if _, err := ParseDoc(json.RawMessage(text)); err != nil {
			t.Errorf("%s: %v", text, err)
		}
	}
	dir, s := saved(t)
	if _, _, err := s.Put("one", "b", Doc{Zones: json.RawMessage(`{}`)}, false); !errors.Is(err, ErrMalformed) {
		t.Fatalf("put: %v", err)
	}
	has(t, dir, "one", "two")
}
