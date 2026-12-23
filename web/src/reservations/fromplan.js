// Elenco delle prenotazioni ricavato dai tavoli in pianta.
import { ROOMS } from '../plan/rooms.js';
import { durationFor } from './model.js';

/**
 * Una prenotazione per ogni tavolo (o gruppo di tavoli della stessa
 * prenotazione). Assegna t.p ai tavoli. Restituisce il nuovo elenco.
 */
export function reservationsFromPlan(tables, geom, previous, nextId) {
  const out = [];
  tables.forEach((t, i) => {
    const prev = t.p != null && previous.find((r) => r.id === t.p);
    const cap = t.h[0] && t.h[1] ? 'si' : !t.h[0] && !t.h[1] ? 'no' : '';
    const existing = prev && out.find((x) => x.id === prev.id);
    if (existing) {
      existing.tv++;
      return;
    }
    const g = geom[i];
    const r = {
      id: prev ? prev.id : nextId(),
      n: prev ? prev.n : 'Tavolo ' + g.id,
      t: prev ? prev.t : '20:30',
      p: prev ? prev.p : g.n,
      d: prev ? prev.d : durationFor(g.n),
      r: g.r >= 0 ? ROOMS[g.r].k : '',
      sh: t.sh || 'I',
      cap,
      tv: 1,
    };
    out.push(r);
    t.p = r.id;
  });
  return out;
}
