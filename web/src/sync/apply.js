// Porta nello stato della pagina quello che arriva dagli altri dispositivi.
import { clone } from '../core/clone.js';
import { META_KEYS, reservationsOf, tablesOf } from './doc.js';

/**
 * Aggiorna lo stato S con il documento view. what dice cosa è cambiato
 * (da doc.touched); null vuol dire tutto. I tavoli toccati vengono
 * sostituiti al loro posto, così gli altri restano gli stessi oggetti.
 * Restituisce true se sono cambiate le impostazioni della pianta.
 */
export function applyView(S, view, what) {
  if (!what) {
    S.tables = clone(tablesOf(view));
    S.res = clone(reservationsOf(view));
    S.zones = clone(view.z);
    return setMeta(S, view.m);
  }
  for (const id of what.t) {
    const i = S.tables.findIndex((t) => t.id === id);
    const v = view.t[id];
    if (v && i >= 0) S.tables[i] = clone(v);
    else if (v) S.tables.push(clone(v));
    else if (i >= 0) S.tables.splice(i, 1);
  }
  if (what.r.size || what.ro) S.res = clone(reservationsOf(view));
  if (what.z) S.zones = clone(view.z);
  return what.m ? setMeta(S, view.m) : false;
}

function setMeta(S, m) {
  let changed = false;
  for (const k of META_KEYS) {
    const v = !!m[k];
    if (S.p[k] !== v) {
      S.p[k] = v;
      changed = true;
    }
  }
  return changed;
}

/** Il prossimo id di prenotazione dopo quelle di S. */
export function nextReservationId(S) {
  return Math.max(S.nid || 1, ...S.res.map((r) => +r.id + 1));
}
