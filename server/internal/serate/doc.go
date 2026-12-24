// Package serate conserva le serate del simulatore e applica le modifiche
// che arrivano dai dispositivi.
package serate

import (
	"encoding/json"
	"maps"
	"slices"
)

// Doc è il contenuto di una serata. Tavoli e prenotazioni sono indicizzati
// per identificativo, così due dispositivi possono modificare elementi
// diversi nello stesso momento senza sovrascriversi.
type Doc struct {
	Tables map[string]json.RawMessage `json:"t"`  // tavoli per id
	Res    map[string]json.RawMessage `json:"r"`  // prenotazioni per id
	Order  []string                   `json:"ro"` // ordine delle prenotazioni
	Zones  json.RawMessage            `json:"z"`  // zone da lasciare libere
	Meta   Settings                   `json:"m"`  // impostazioni della pianta, per nome
}

// Settings are the settings of an evening, by name.
type Settings map[string]json.RawMessage

// UnmarshalJSON reads anything that is not an object as no settings: an
// evening is not lost for the sake of them.
func (s *Settings) UnmarshalJSON(b []byte) error {
	var m map[string]json.RawMessage
	if json.Unmarshal(b, &m) != nil {
		m = nil
	}
	*s = m
	return nil
}

// Op è una singola modifica a un documento.
//
//	k="t"  id=tavolo       v=tavolo, o null per eliminarlo
//	k="r"  id=prenotazione v=prenotazione, o null per eliminarla
//	k="ro" v=nuovo ordine delle prenotazioni
//	k="z"  v=zone libere
//	k="m"  id=setting        v=its value, or null to remove it
//	k="mf" v=settings by name, applied only where the evening has none of them
type Op struct {
	K  string          `json:"k"`
	ID string          `json:"id,omitempty"`
	V  json.RawMessage `json:"v"`
}

// clone copies d as far as Apply changes it.
func (d Doc) clone() Doc {
	d.Tables, d.Res, d.Meta = maps.Clone(d.Tables), maps.Clone(d.Res), maps.Clone(d.Meta)
	d.Order = slices.Clone(d.Order)
	d.Normalize()
	return d
}

// Normalize sostituisce le parti mancanti con valori vuoti.
func (d *Doc) Normalize() {
	if d.Tables == nil {
		d.Tables = map[string]json.RawMessage{}
	}
	if d.Res == nil {
		d.Res = map[string]json.RawMessage{}
	}
	if d.Meta == nil {
		d.Meta = Settings{}
	}
	if d.Order == nil {
		d.Order = []string{}
	}
}

func isNull(v json.RawMessage) bool { return len(v) == 0 || string(v) == "null" }

// Apply applica una modifica. Le modifiche sconosciute vengono ignorate.
func (d *Doc) Apply(o Op) {
	switch o.K {
	case "t":
		if isNull(o.V) {
			delete(d.Tables, o.ID)
		} else {
			d.Tables[o.ID] = o.V
		}
	case "r":
		d.applyRes(o)
	case "ro":
		var order []string
		if json.Unmarshal(o.V, &order) == nil {
			d.Order = order
		}
	case "z":
		d.Zones = o.V
	case "m":
		d.applySetting(o)
	case "mf":
		d.fillSettings(o.V)
	}
}

func (d *Doc) applyRes(o Op) {
	if isNull(o.V) {
		delete(d.Res, o.ID)
		kept := d.Order[:0]
		for _, id := range d.Order {
			if id != o.ID {
				kept = append(kept, id)
			}
		}
		d.Order = kept
		return
	}
	if _, exists := d.Res[o.ID]; !exists {
		d.Order = append(d.Order, o.ID)
	}
	d.Res[o.ID] = o.V
}

// applySetting changes one setting. Without an id it is all of them together,
// as an earlier page sent them: ignored.
func (d *Doc) applySetting(o Op) {
	if o.ID == "" {
		return
	}
	if isNull(o.V) {
		delete(d.Meta, o.ID)
	} else {
		d.Meta[o.ID] = o.V
	}
}

// fillSettings writes the settings of v only where none of them is there, so
// that what a page fills in never writes over what somebody chose.
func (d *Doc) fillSettings(v json.RawMessage) {
	var fill map[string]json.RawMessage
	if json.Unmarshal(v, &fill) != nil {
		return
	}
	for k := range fill {
		if _, ok := d.Meta[k]; ok {
			return
		}
	}
	for k, value := range fill {
		d.Meta[k] = value
	}
}
