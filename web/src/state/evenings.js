// Serate salvate: pianta, elenco, zone e porte di una serata.
import { clone } from '../core/clone.js';
import { normalizeReservation, normalizeTable } from './restore.js';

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
  s.res = c.res.map(normalizeReservation);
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

/** A value as text that does not depend on the order of the keys, nor on empty ones. */
const stable = (value) =>
  JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .filter((k) => v[k] != null)
            .map((k) => [k, v[k]]),
        )
      : v,
  );

/** What an evening keeps: of the state on screen, or of a saved one. */
const contents = ({ tables, res, zones }, { doors, party, merge }) =>
  stable([
    clone(tables).map(normalizeTable),
    clone(res).map(normalizeReservation),
    zones || [],
    !!doors,
    !!party,
    !!merge,
  ]);

/** The plan and the list on screen, to compare them later. */
export const fingerprint = (s) => contents(s, s.p);

/** True when the evening with the current name was saved or opened in this app. */
export const isOpen = (s) => s.opened === s.name && !!s.scen[s.name];

/** True when the open evening is no longer as it was saved. */
export const isChanged = (s) => isOpen(s) && fingerprint(s) !== contents(s.scen[s.name], s.scen[s.name]);

/** True when leaving the plan and the list on screen would lose them. */
export function isUnsaved(s) {
  const now = fingerprint(s);
  return now !== s.fresh && !Object.values(s.scen).some((d) => contents(d, d) === now);
}
