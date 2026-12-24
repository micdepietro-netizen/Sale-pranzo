package serate

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"testing"
	"time"
)

func openTemp(t *testing.T) (*Store, string) {
	t.Helper()
	dir := t.TempDir()
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	return s, dir
}

func TestPutCreatesThenReplaces(t *testing.T) {
	s, _ := openTemp(t)
	seq, kept, err := s.Put("31/12", "Anna", Doc{}, false)
	if err != nil || seq != 1 || kept {
		t.Fatalf("create: seq=%d kept=%v err=%v", seq, kept, err)
	}
	seq, _, _ = s.Put("31/12", "Luca", Doc{}, false)
	if seq != 2 {
		t.Fatalf("replace should bump seq to 2, got %d", seq)
	}
	b, _ := s.Get("31/12")
	var x Serata
	_ = json.Unmarshal(b, &x)
	if x.By != "Luca" || x.Doc.Tables == nil {
		t.Fatalf("replaced serata: %+v", x)
	}
}

func TestPutKeepLeavesExistingAlone(t *testing.T) {
	s, _ := openTemp(t)
	_, _, _ = s.Put("a", "Anna", Doc{Zones: raw(`[1]`)}, false)
	seq, kept, err := s.Put("a", "Luca", Doc{}, true)
	if err != nil || !kept || seq != 1 {
		t.Fatalf("keep: seq=%d kept=%v err=%v", seq, kept, err)
	}
	b, _ := s.Get("a")
	var x Serata
	_ = json.Unmarshal(b, &x)
	if x.By != "Anna" || string(x.Doc.Zones) != `[1]` {
		t.Fatalf("existing serata changed: %+v", x)
	}
	// keep on a new name still creates it
	if _, kept, _ := s.Put("b", "Luca", Doc{}, true); kept {
		t.Fatal("keep must create a missing serata")
	}
}

func TestPutRejectsBlankName(t *testing.T) {
	s, _ := openTemp(t)
	if _, _, err := s.Put("   ", "", Doc{}, false); !errors.Is(err, ErrBadName) {
		t.Fatalf("got %v, want ErrBadName", err)
	}
}

func TestApplyUpdatesSeqTimeAndAuthor(t *testing.T) {
	s, _ := openTemp(t)
	now := time.UnixMilli(1000)
	s.now = func() time.Time { return now }
	_, _, _ = s.Put("a", "Anna", Doc{}, false)
	now = time.UnixMilli(5000)
	seq, err := s.Apply("a", "Luca", []Op{{K: "t", ID: "x", V: raw(`{"k":1}`)}})
	if err != nil || seq != 2 {
		t.Fatalf("apply: seq=%d err=%v", seq, err)
	}
	info := s.List()[0]
	if info.SavedAt != 5000 || info.By != "Luca" {
		t.Fatalf("info after apply: %+v", info)
	}
}

func TestApplyAndGetOnMissingSerata(t *testing.T) {
	s, _ := openTemp(t)
	if _, err := s.Apply("nope", "", nil); !errors.Is(err, ErrNotFound) {
		t.Fatalf("apply: got %v", err)
	}
	if _, err := s.Get("nope"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("get: got %v", err)
	}
}

func TestListNewestFirstThenByName(t *testing.T) {
	s, _ := openTemp(t)
	at := int64(0)
	s.now = func() time.Time { return time.UnixMilli(at) }
	at = 10
	_, _, _ = s.Put("b", "", Doc{}, false)
	_, _, _ = s.Put("a", "", Doc{}, false)
	at = 20
	_, _, _ = s.Put("c", "", Doc{}, false)
	var names []string
	for _, i := range s.List() {
		names = append(names, i.Name)
	}
	if strings.Join(names, ",") != "c,a,b" {
		t.Fatalf("order: %v", names)
	}
}

func TestListSaysDateAndGroups(t *testing.T) {
	s, _ := openTemp(t)
	_, _, _ = s.Put("a", "", Doc{Res: map[string]json.RawMessage{"1": raw(`{}`)}, Meta: Settings{"date": raw(`"2026-12-31"`)}}, false)
	_, _, _ = s.Put("b", "", Doc{Meta: Settings{"date": raw(`7`)}}, false)
	list := s.List()
	sort.Slice(list, func(i, j int) bool { return list[i].Name < list[j].Name })
	if list[0].Date != "2026-12-31" || list[0].Groups != 1 || list[1].Date != "" || list[1].Groups != 0 {
		t.Fatalf("list: %+v", list)
	}
}

func TestDelete(t *testing.T) {
	s, _ := openTemp(t)
	_, _, _ = s.Put("a", "", Doc{}, false)
	s.Delete("a")
	s.Delete("never-existed")
	if len(s.List()) != 0 {
		t.Fatal("serata not deleted")
	}
}

func TestFlushAndReopen(t *testing.T) {
	s, dir := openTemp(t)
	_, _, _ = s.Put("a", "Anna", Doc{Tables: map[string]json.RawMessage{"t1": raw(`{"x":1}`)}}, false)
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	again, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	b, err := again.Get("a")
	if err != nil || !strings.Contains(string(b), `"t1":{"x":1}`) {
		t.Fatalf("reopened: %s %v", b, err)
	}
	if _, err := os.Stat(filepath.Join(dir, "serate.json.tmp")); !os.IsNotExist(err) {
		t.Fatal("temporary file left behind")
	}
}

func TestScheduledSaveWritesFile(t *testing.T) {
	old := SaveDelay
	SaveDelay = 5 * time.Millisecond
	t.Cleanup(func() { SaveDelay = old })
	s, dir := openTemp(t)
	_, _, _ = s.Put("a", "", Doc{}, false)
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if b, err := os.ReadFile(filepath.Join(dir, "serate.json")); err == nil && strings.Contains(string(b), `"a"`) {
			return
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatal("serate.json was not written")
}

func TestCorruptFileIsKeptAside(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "serate.json"), []byte("{broken"), 0o644); err != nil {
		t.Fatal(err)
	}
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(s.List()) != 0 {
		t.Fatal("expected an empty store")
	}
	if b, err := os.ReadFile(filepath.Join(dir, "serate.json.rotto")); err != nil || string(b) != "{broken" {
		t.Fatalf("backup copy: %q %v", b, err)
	}
}

func TestOpenFailsWhenFolderCannotBeCreated(t *testing.T) {
	file := filepath.Join(t.TempDir(), "file")
	if err := os.WriteFile(file, nil, 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := Open(filepath.Join(file, "sub")); err == nil {
		t.Fatal("expected an error")
	}
}

func TestFlushFailsWhenFolderIsGone(t *testing.T) {
	s, dir := openTemp(t)
	if err := os.RemoveAll(dir); err != nil {
		t.Fatal(err)
	}
	if err := s.Flush(); err == nil {
		t.Fatal("expected an error")
	}
}
