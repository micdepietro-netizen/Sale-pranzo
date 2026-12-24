package serate

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestSettingsThatAreNoObjectAreNone(t *testing.T) {
	for _, m := range []string{`[]`, `"x"`, `3`, `true`, `null`} {
		var d Doc
		if err := json.Unmarshal([]byte(`{"t":{},"m":`+m+`}`), &d); err != nil {
			t.Fatalf("m=%s: %v", m, err)
		}
		d.Normalize()
		if got, _ := json.Marshal(d.Meta); string(got) != `{}` {
			t.Fatalf("m=%s: %s", m, got)
		}
		d.Apply(Op{K: "m", ID: "doors", V: json.RawMessage("true")})
	}
}

// open writes the archive, starts on it, changes it and starts again.
func reopened(t *testing.T, archive string) (string, *Store) {
	t.Helper()
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "serate.json"), []byte(archive), 0o644); err != nil {
		t.Fatal(err)
	}
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	var d Doc
	if _, _, err := s.Put("new", "a", d, false); err != nil {
		t.Fatal(err)
	}
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	again, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	return dir, again
}

func TestAnEveningThatCannotBeReadDoesNotTakeTheOthers(t *testing.T) {
	const bad = `{"name":"bad","seq":"seven","doc":{"r":{"1":{"n":"Rossi"}}}}`
	dir, s := reopened(t, `{"serate":{
		"list":{"name":"list","seq":1,"doc":{"m":[]}},
		"nothing":{"name":"nothing","seq":1,"doc":{"m":null}},
		"bad":`+bad+`,
		"void":null,
		"good":{"name":"good","seq":4,"doc":{"m":{"doors":true}}}}}`)
	for _, name := range []string{"list", "nothing", "good", "new"} {
		if _, err := s.Get(name); err != nil {
			t.Errorf("%s: %v", name, err)
		}
	}
	if len(s.List()) != 4 {
		t.Errorf("list = %v", s.List())
	}
	aside, err := os.ReadFile(filepath.Join(dir, "serate.json.rotto"))
	if err != nil || !strings.Contains(string(aside), bad) {
		t.Fatalf("set aside: %v %s", err, aside)
	}
}

func TestACopySetAsideIsNotWrittenOver(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "serate.json")
	for _, content := range []string{`first {`, `{"serate":{"bad":3}}`} {
		if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
		if _, err := Open(dir); err != nil {
			t.Fatal(err)
		}
	}
	copies, _ := filepath.Glob(path + ".rotto*")
	if len(copies) != 2 {
		t.Fatalf("copies = %v", copies)
	}
}
