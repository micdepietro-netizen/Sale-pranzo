// Porta nello stato della pagina quello che arriva dagli altri dispositivi.
import { clone } from '../core/clone.js';
import { CLEARABLE, cleanReservation, cleanTable, complete, entryOf, writeEntries } from '../state/entries.js';
import { META_KEYS, reservationsOf, tablesOf } from './doc.js';

/**
 * Aggiorna lo stato S con il documento view. what dice cosa è cambiato
 * (da doc.touched); null vuol dire tutto. I tavoli toccati vengono
 * sostituiti al loro posto, così gli altri restano gli stessi oggetti.
 * Restituisce true se sono cambiate le impostazioni della pianta.
 */
export function applyView(S, view, what) {
  if (!what) {
    S.tables = clone(tablesOf(view)).map(cleanTable);
    S.res = clone(reservationsOf(view)).map(cleanReservation);
    S.zones = clone(view.z);
    return setMeta(S, view);
  }
  for (const id of what.t) {
    const i = S.tables.findIndex((t) => t.id === id);
    const v = view.t[id];
    if (v && i >= 0) S.tables[i] = cleanTable(clone(v));
    else if (v) S.tables.push(cleanTable(clone(v)));
    else if (i >= 0) S.tables.splice(i, 1);
  }
  if (what.r.size || what.ro) S.res = clone(reservationsOf(view)).map(cleanReservation);
  if (what.z) S.zones = clone(view.z);
  return what.m ? setMeta(S, view) : false;
}

/**
 * The settings of the view. A missing one is "not known" (the evening was saved
 * before it had them): the one here stays. view.was is what the screen was last
 * known to hold, and what has not changed since is not written again; without it
 * the evening is being opened.
 */
function setMeta(S, view) {
  const { m, was } = view;
  let changed = false;
  for (const k of META_KEYS) {
    const v = !!m[k];
    if (S.p[k] !== v) {
      S.p[k] = v;
      changed = true;
    }
  }
  const news = { ...m };
  if (was) for (const k in news) if (k in was && entryOf(was, k) === entryOf(news, k)) delete news[k];
  // No date or no limit, said by settings that know them. One set here and not
  // yet told stays.
  const none = complete(m) ? CLEARABLE.filter((k) => !(k in m) && (!was || k in was)) : [];
  // The date on screen may be of another evening, which says nothing of this one.
  S.sim ||= {};
  if (!was && !complete(m) && S.sim.sharedAs !== S.name) none.push('date');
  S.sim.sharedAs = S.name;
  return writeEntries(S, news, none) || changed;
}

/** Il prossimo id di prenotazione dopo quelle di S. */
export function nextReservationId(S) {
  return Math.max(S.nid || 1, ...S.res.map((r) => +r.id + 1));
}
