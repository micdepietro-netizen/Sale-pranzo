package serate

import (
	"bytes"
	"encoding/json"
	"errors"
)

// MaxDepth and MaxValue limit one value of a page: how deep it nests, and its
// bytes. Far more than an evening needs.
const (
	MaxDepth = 32
	MaxValue = 64 << 10
)

// small reports whether v is within MaxDepth and MaxValue.
func small(v json.RawMessage) bool {
	if len(v) > MaxValue {
		return false
	}
	depth, text, escaped := 0, false, false
	for _, c := range v {
		switch {
		case escaped:
			escaped = false
		case text:
			escaped, text = c == '\\', c != '"'
		case c == '"':
			text = true
		case c == '{' || c == '[':
			if depth++; depth > MaxDepth {
				return false
			}
		case c == '}' || c == ']':
			depth--
		}
	}
	return true
}

// readsBack reports whether an evening encoded as b is read again from the
// archive, with the decoder and in the shape that reads the archive.
func readsBack(name string, b []byte) bool {
	whole, err := json.Marshal(rawFormat{map[string]json.RawMessage{name: b}})
	if err != nil {
		return false
	}
	_, bad, err := decode(whole)
	return err == nil && len(bad) == 0
}

// accepts refuses an evening that could not be read once saved.
func accepts(x *Serata) error {
	if b, err := json.Marshal(x); err != nil || !readsBack(x.Name, b) {
		return ErrMalformed
	}
	return nil
}

// ErrMalformed is what arrives and is not accepted: nothing is changed.
var ErrMalformed = errors.New("dati non validi")

func isObject(v json.RawMessage) bool { return bytes.HasPrefix(bytes.TrimSpace(v), []byte("{")) }

func isList(v json.RawMessage) bool { return bytes.HasPrefix(bytes.TrimSpace(v), []byte("[")) }

// isTexts reports whether v is a list of texts.
func isTexts(v json.RawMessage) bool {
	var list []any
	if !isList(v) || json.Unmarshal(v, &list) != nil {
		return false
	}
	for _, x := range list {
		if _, ok := x.(string); !ok {
			return false
		}
	}
	return true
}

// ParseDoc reads an evening sent by a page. Unlike one read from the archive,
// where what can be saved is saved, a malformed one is refused.
func ParseDoc(raw json.RawMessage) (Doc, error) {
	var in struct {
		Tables map[string]json.RawMessage `json:"t"`
		Res    map[string]json.RawMessage `json:"r"`
		Order  json.RawMessage            `json:"ro"`
		Zones  json.RawMessage            `json:"z"`
		Meta   json.RawMessage            `json:"m"`
	}
	if !isObject(raw) || json.Unmarshal(raw, &in) != nil {
		return Doc{}, ErrMalformed
	}
	var d Doc
	if (!isNull(in.Order) && !isTexts(in.Order)) || (!isNull(in.Meta) && !isObject(in.Meta)) ||
		json.Unmarshal(raw, &d) != nil {
		return Doc{}, ErrMalformed
	}
	return d, d.check()
}

// check verifies the parts of a document that are kept as they came.
func (d Doc) check() error {
	for _, part := range []map[string]json.RawMessage{d.Tables, d.Res} {
		for _, v := range part {
			if !isObject(v) || !small(v) {
				return ErrMalformed
			}
		}
	}
	if !isNull(d.Zones) && (!isList(d.Zones) || !small(d.Zones)) {
		return ErrMalformed
	}
	for _, v := range d.Meta {
		if !small(v) {
			return ErrMalformed
		}
	}
	return nil
}

// check verifies an operation sent by a page.
func (o Op) check() error {
	ok := false
	switch o.K {
	case "t", "r":
		ok = o.ID != "" && (isNull(o.V) || isObject(o.V))
	case "ro":
		ok = isTexts(o.V)
	case "z":
		ok = isList(o.V)
	case "m":
		ok = o.ID != "" && len(o.V) > 0
	case "mf":
		ok = isObject(o.V)
	}
	if !ok || !small(o.V) {
		return ErrMalformed
	}
	return nil
}
