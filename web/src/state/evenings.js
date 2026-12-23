// Serate salvate: pianta, elenco, zone e porte di una serata.
import { clone } from '../core/clone.js';

/** Salva la serata corrente con quel nome. */
export function saveEvening(s, name, now = Date.now()) {
  s.scen = s.scen || {};
  s.scenDel = s.scenDel || {};
  s.scen[name] = clone({
    tables: s.tables,
    res: s.res,
    zones: s.zones,
    doors: s.p.doors,
    party: s.p.party,
    merge: !!s.p.merge,
    savedAt: now,
  });
  delete s.scenDel[name];
}

/** Carica la serata salvata con quel nome. Restituisce false se non c'è. */
export function loadEvening(s, name) {
  const d = s.scen && s.scen[name];
  if (!d) return false;
  const c = clone(d);
  s.tables = c.tables;
  s.res = c.res;
  s.zones = c.zones || [];
  s.p.doors = !!c.doors;
  s.p.party = !!c.party;
  s.p.merge = !!c.merge;
  s.nid = Math.max(s.nid, ...s.res.map((r) => r.id + 1));
  return true;
}

/** Elimina la serata, ricordando quando, per le sincronizzazioni. */
export function deleteEvening(s, name, now = Date.now()) {
  if (!name || !s.scen[name]) return false;
  delete s.scen[name];
  s.scenDel = s.scenDel || {};
  s.scenDel[name] = now;
  return true;
}

/** Nomi delle serate, dalla salvata più di recente. */
export function eveningNames(s) {
  return Object.keys(s.scen || {}).sort((a, b) => (s.scen[b].savedAt || 0) - (s.scen[a].savedAt || 0));
}
