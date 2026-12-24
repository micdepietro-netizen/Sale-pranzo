package serate

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func opened(t *testing.T) (string, *Store) {
	t.Helper()
	dir := t.TempDir()
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	// Before the folder is removed: no timer left, and the write under way over.
	// The lock is kept, so that none starts after.
	t.Cleanup(func() {
		s.saving.Lock()
		s.mu.Lock()
		defer s.mu.Unlock()
		if s.timer != nil {
			s.timer.Stop()
		}
	})
	return dir, s
}

func TestSavedReturnsOnceTheChangeIsInPlace(t *testing.T) {
	dir, s := opened(t)
	put(t, s, "one")
	if err := s.Saved(); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(read(t, filepath.Join(dir, "serate.json")), `"one"`) {
		t.Fatal("not in the file")
	}
}

func TestAWriteThatFailsIsSaidAndTheSameRequestCanComeAgain(t *testing.T) {
	dir, s := opened(t)
	var broken atomic.Bool
	broken.Store(true)
	setWrite(s, func(path string, b []byte) error {
		if broken.Load() {
			return errFull
		}
		return writeSynced(path, b)
	})
	put(t, s, "one")
	// Twice: with nothing new, as for an evening that is kept, still not saved.
	for range 2 {
		if err := s.Saved(); !errors.Is(err, errFull) {
			t.Fatalf("err = %v", err)
		}
	}
	if _, err := os.Stat(filepath.Join(dir, "serate.json")); err == nil {
		t.Fatal("a file was written")
	}
	broken.Store(false)
	put(t, s, "one")
	if err := s.Saved(); err != nil {
		t.Fatal(err)
	}
	has(t, dir, "one")
}

func TestASlowDiskIsSaidBeforeThePageGivesUp(t *testing.T) {
	_, s := opened(t)
	release := make(chan struct{})
	setWrite(s, func(path string, b []byte) error {
		<-release
		return writeSynced(path, b)
	})
	s.limit = 20 * time.Millisecond
	put(t, s, "one")
	if err := s.Saved(); !errors.Is(err, ErrSlow) {
		t.Fatalf("err = %v", err)
	}
	close(release)
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
}

func TestRequestsThatArriveTogetherShareAWriteAndNoneIsPostponed(t *testing.T) {
	_, s := opened(t)
	var writes atomic.Int32
	setWrite(s, func(path string, b []byte) error {
		if strings.HasSuffix(path, "serate.json.tmp") {
			writes.Add(1)
			time.Sleep(5 * time.Millisecond)
		}
		return writeSynced(path, b)
	})
	const devices, each = 5, 40
	done := make(chan time.Duration, devices*each)
	for range devices {
		go func() {
			for range each {
				start := time.Now()
				_, _, err := s.Put("one", "a", Doc{}, false)
				if err == nil {
					err = s.Saved()
				}
				if err != nil {
					t.Error(err)
				}
				done <- time.Since(start)
			}
		}()
	}
	var longest time.Duration
	for range devices * each {
		longest = max(longest, <-done)
	}
	if n := writes.Load(); n > devices*each/2 {
		t.Errorf("%d writes for %d changes", n, devices*each)
	}
	// Far from the 10 seconds a page waits, also on a busy machine.
	if longest > 3*time.Second {
		t.Errorf("longest wait %v", longest)
	}
}

func nested(levels int) json.RawMessage {
	return json.RawMessage(strings.Repeat(`{"a":`, levels) + `1` + strings.Repeat(`}`, levels))
}

func TestNestingAndSizeAreLimited(t *testing.T) {
	_, s := opened(t)
	put(t, s, "one")
	apply := func(v json.RawMessage) error {
		_, err := s.Apply("one", "a", []Op{{K: "t", ID: "a", V: v}})
		return err
	}
	if err := apply(nested(MaxDepth)); err != nil {
		t.Fatalf("at the limit: %v", err)
	}
	before, _ := s.Get("one")
	for name, v := range map[string]json.RawMessage{
		"one level more": nested(MaxDepth + 1),
		"very deep":      nested(9999),
		"too large":      json.RawMessage(`{"a":"` + strings.Repeat("x", MaxValue) + `"}`),
	} {
		if err := apply(v); !errors.Is(err, ErrMalformed) {
			t.Errorf("%s: %v", name, err)
		}
		if _, err := ParseDoc(json.RawMessage(`{"t":{"a":` + string(v) + `}}`)); !errors.Is(err, ErrMalformed) {
			t.Errorf("%s, whole: %v", name, err)
		}
	}
	// Brackets in a text are not levels.
	if err := apply(json.RawMessage(`{"n":"` + strings.Repeat("[", 100) + `\"{"}`)); err != nil {
		t.Errorf("brackets in a text: %v", err)
	}
	if after, _ := s.Get("one"); len(after) == len(before) {
		t.Fatal("nothing applied")
	}
}

// What the check on entry accepts, the decoder of the archive reads: the
// deepest value accepted is saved and read again.
func TestWhatIsAcceptedIsReadAgain(t *testing.T) {
	dir, s := opened(t)
	doc := Doc{
		Tables: map[string]json.RawMessage{"a": nested(MaxDepth)},
		Res:    map[string]json.RawMessage{"1": nested(MaxDepth)},
		Meta:   Settings{"x": nested(MaxDepth)},
	}
	if _, _, err := s.Put("one", "a", doc, false); err != nil {
		t.Fatal(err)
	}
	if err := s.Saved(); err != nil {
		t.Fatal(err)
	}
	has(t, dir, "one")
}

// Refused changes nothing, in memory or in the file.
func TestWhatDoesNotReadBackIsRefused(t *testing.T) {
	dir, s := opened(t)
	put(t, s, "one")
	if err := s.Saved(); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, "serate.json")
	file := read(t, path)
	before, _ := s.Get("one")
	bad := Doc{Zones: json.RawMessage(`[`)}
	if _, _, err := s.Put("one", "b", bad, false); !errors.Is(err, ErrMalformed) {
		t.Fatalf("put: %v", err)
	}
	ops := []Op{{K: "m", ID: "doors", V: json.RawMessage(`{`)}}
	if _, err := s.Apply("one", "b", ops); !errors.Is(err, ErrMalformed) {
		t.Fatalf("apply: %v", err)
	}
	if after, _ := s.Get("one"); string(after) != string(before) || read(t, path) != file {
		t.Fatal("something changed")
	}
}

func BenchmarkCheckAndApply(b *testing.B) {
	s, err := Open(b.TempDir())
	if err != nil {
		b.Fatal(err)
	}
	d := Doc{Tables: map[string]json.RawMessage{}, Res: map[string]json.RawMessage{}}
	for i := range 80 {
		id := strings.Repeat("i", 8) + string(rune('A'+i))
		d.Res[id] = json.RawMessage(`{"id":12,"n":"Gruppo dodici","t":"20:30","p":8,"d":105,"r":"","sh":"A","arr":1230,"left":1330}`)
		d.Order = append(d.Order, id)
		if i < 60 {
			d.Tables[id] = json.RawMessage(`{"id":"abcdefgh","x":120,"y":800,"k":1,"h":[1,1],"p":12,"pp":0,"sh":"I","a":0,"rot":0,"mir":0,"in":1,"s":1200,"e":1330}`)
		}
	}
	if _, _, err := s.Put("one", "a", d, false); err != nil {
		b.Fatal(err)
	}
	s.delay = time.Hour
	b.ResetTimer()
	for b.Loop() {
		if _, err := s.Apply("one", "a", []Op{{K: "t", ID: "x", V: d.Res["iiiiiiiiA"]}}); err != nil {
			b.Fatal(err)
		}
	}
}
