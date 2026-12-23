package serate

import (
	"encoding/json"
	"strings"
	"testing"
)

func newDoc() *Doc {
	d := &Doc{}
	d.Normalize()
	return d
}

func raw(s string) json.RawMessage { return json.RawMessage(s) }

func TestNormalizeFillsEmptyParts(t *testing.T) {
	d := &Doc{}
	d.Normalize()
	if d.Tables == nil || d.Res == nil || d.Order == nil {
		t.Fatalf("Normalize left nil parts: %+v", d)
	}
}

func TestTableUpsertAndDelete(t *testing.T) {
	d := newDoc()
	d.Apply(Op{K: "t", ID: "a", V: raw(`{"x":1}`)})
	d.Apply(Op{K: "t", ID: "b", V: raw(`{"x":2}`)})
	d.Apply(Op{K: "t", ID: "a", V: raw(`{"x":3}`)})
	d.Apply(Op{K: "t", ID: "b", V: raw(`null`)})
	if len(d.Tables) != 1 || string(d.Tables["a"]) != `{"x":3}` {
		t.Fatalf("tables: %v", d.Tables)
	}
}

func TestReservationOrderFollowsInsertsAndDeletes(t *testing.T) {
	d := newDoc()
	d.Apply(Op{K: "r", ID: "1", V: raw(`{}`)})
	d.Apply(Op{K: "r", ID: "2", V: raw(`{}`)})
	d.Apply(Op{K: "r", ID: "1", V: raw(`{"n":1}`)}) // an update keeps its place
	d.Apply(Op{K: "r", ID: "3", V: raw(`{}`)})
	d.Apply(Op{K: "r", ID: "2"}) // no value deletes
	if got := strings.Join(d.Order, ","); got != "1,3" {
		t.Fatalf("order = %s, want 1,3", got)
	}
	if string(d.Res["1"]) != `{"n":1}` || d.Res["2"] != nil {
		t.Fatalf("reservations: %v", d.Res)
	}
}

func TestOrderReplacedAndBadOrderIgnored(t *testing.T) {
	d := newDoc()
	d.Apply(Op{K: "ro", V: raw(`["b","a"]`)})
	if strings.Join(d.Order, ",") != "b,a" {
		t.Fatalf("order: %v", d.Order)
	}
	d.Apply(Op{K: "ro", V: raw(`not json`)})
	if strings.Join(d.Order, ",") != "b,a" {
		t.Fatalf("a malformed order must be ignored: %v", d.Order)
	}
}

func TestZonesMetaAndUnknownOps(t *testing.T) {
	d := newDoc()
	d.Apply(Op{K: "z", V: raw(`[[1,2,3,4]]`)})
	d.Apply(Op{K: "m", V: raw(`{"merge":true}`)})
	d.Apply(Op{K: "zzz", ID: "x", V: raw(`1`)})
	if string(d.Zones) != `[[1,2,3,4]]` || string(d.Meta) != `{"merge":true}` {
		t.Fatalf("zones/meta: %s %s", d.Zones, d.Meta)
	}
	if len(d.Tables)+len(d.Res) != 0 {
		t.Fatal("an unknown op must not change tables or reservations")
	}
}
