// Package serate conserva le serate del simulatore e applica le modifiche
// che arrivano dai dispositivi.
package serate

import "encoding/json"

// Doc è il contenuto di una serata. Tavoli e prenotazioni sono indicizzati
// per identificativo, così due dispositivi possono modificare elementi
// diversi nello stesso momento senza sovrascriversi.
type Doc struct {
	Tables map[string]json.RawMessage `json:"t"`  // tavoli per id
	Res    map[string]json.RawMessage `json:"r"`  // prenotazioni per id
	Order  []string                   `json:"ro"` // ordine delle prenotazioni
	Zones  json.RawMessage            `json:"z"`  // zone da lasciare libere
	Meta   json.RawMessage            `json:"m"`  // impostazioni della pianta
}

// Op è una singola modifica a un documento.
//
//	k="t"  id=tavolo       v=tavolo, o null per eliminarlo
//	k="r"  id=prenotazione v=prenotazione, o null per eliminarla
//	k="ro" v=nuovo ordine delle prenotazioni
//	k="z"  v=zone libere
//	k="m"  v=impostazioni della pianta
type Op struct {
	K  string          `json:"k"`
	ID string          `json:"id,omitempty"`
	V  json.RawMessage `json:"v"`
}

// Normalize sostituisce le parti mancanti con valori vuoti.
func (d *Doc) Normalize() {
	if d.Tables == nil {
		d.Tables = map[string]json.RawMessage{}
	}
	if d.Res == nil {
		d.Res = map[string]json.RawMessage{}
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
		d.Meta = o.V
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
