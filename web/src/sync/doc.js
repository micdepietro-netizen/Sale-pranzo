// La serata come documento condiviso con il server: tavoli e prenotazioni
// per identificativo, ordine delle prenotazioni, zone libere e impostazioni
// della pianta. Stesso formato e stesse regole del server (serate.Doc).
import { clone } from '../core/clone.js';
import { readEntries } from '../state/entries.js';

/** Impostazioni di sì o no. The others, with values, are in state/entries.js. */
export const META_KEYS = ['doors', 'party', 'merge'];

/** Documento vuoto. */
export const emptyDoc = () => ({ t: {}, r: {}, ro: [], z: [], m: {} });

/**
 * Testo di un valore con le chiavi in ordine, per confrontare due valori
 * uguali anche se le chiavi sono state scritte in un altro ordine.
 */
export function canonical(v) {
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  if (v && typeof v === 'object') {
    return (
      '{' +
      Object.keys(v)
        .filter((k) => v[k] !== undefined)
        .sort()
        .map((k) => JSON.stringify(k) + ':' + canonical(v[k]))
        .join(',') +
      '}'
    );
  }
  return JSON.stringify(v ?? null);
}

/** Completa un documento arrivato dal server. */
export function normalizeDoc(d) {
  return { t: d?.t || {}, r: d?.r || {}, ro: d?.ro || [], z: d?.z || [], m: d?.m || {} };
}

/**
 * Documento dei tavoli, delle prenotazioni, delle zone e delle impostazioni.
 * newId() dà l'identificativo ai tavoli che non l'hanno ancora (lo scrive nel tavolo).
 */
export function toDoc(state, newId) {
  const d = emptyDoc();
  for (const t of state.tables) {
    if (!t.id) t.id = newId();
    d.t[t.id] = t;
  }
  for (const r of state.res) {
    d.r[String(r.id)] = r;
    d.ro.push(String(r.id));
  }
  d.z = state.zones || [];
  for (const k of META_KEYS) d.m[k] = !!state.p[k];
  Object.assign(d.m, readEntries(state));
  return clone(d);
}

/** Prenotazioni del documento nell'ordine giusto. */
export function reservationsOf(d) {
  const seen = new Set();
  const out = [];
  for (const id of d.ro) {
    if (d.r[id] && !seen.has(id)) {
      seen.add(id);
      out.push(d.r[id]);
    }
  }
  for (const id of Object.keys(d.r)) if (!seen.has(id)) out.push(d.r[id]);
  return out;
}

/** Tavoli del documento, in un ordine uguale su tutti i dispositivi. */
export function tablesOf(d) {
  return Object.keys(d.t)
    .sort()
    .map((id) => d.t[id]);
}

/** Modifiche che portano dal documento a al documento b. */
export function diff(a, b) {
  const ops = [];
  const keys = (x, y) => [...new Set([...Object.keys(x), ...Object.keys(y)])].sort();
  for (const id of keys(a.t, b.t)) {
    if (canonical(a.t[id]) !== canonical(b.t[id])) ops.push({ k: 't', id, v: b.t[id] ?? null });
  }
  for (const id of keys(a.r, b.r)) {
    if (canonical(a.r[id]) !== canonical(b.r[id])) ops.push({ k: 'r', id, v: b.r[id] ?? null });
  }
  // Dopo le modifiche alle prenotazioni l'ordine del server può già essere giusto.
  if (canonical(applyOps(a, ops).ro) !== canonical(b.ro)) ops.push({ k: 'ro', v: b.ro });
  if (canonical(a.z) !== canonical(b.z)) ops.push({ k: 'z', v: b.z });
  for (const id of keys(a.m, b.m)) {
    if (canonical(a.m[id]) !== canonical(b.m[id])) ops.push({ k: 'm', id, v: b.m[id] ?? null });
  }
  return ops;
}

/** Applica le modifiche come fa il server, su una copia. */
export function applyOps(doc, ops) {
  const d = clone(doc);
  for (const o of ops) {
    const v = o.v ?? null;
    if (o.k === 't') {
      if (v === null) delete d.t[o.id];
      else d.t[o.id] = clone(v);
    } else if (o.k === 'r') {
      if (v === null) {
        delete d.r[o.id];
        d.ro = d.ro.filter((id) => id !== o.id);
      } else {
        if (!(o.id in d.r)) d.ro.push(o.id);
        d.r[o.id] = clone(v);
      }
    } else if (o.k === 'ro') {
      if (Array.isArray(v)) d.ro = [...v];
    } else if (o.k === 'z') d.z = v ?? [];
    else if (o.k === 'mf') {
      // Filled in only where none of them is there: nothing chosen is written over.
      if (!Object.keys(v ?? {}).some((key) => key in d.m)) Object.assign(d.m, clone(v));
    } else if (o.k === 'm' && o.id !== undefined) {
      if (v === null) delete d.m[o.id];
      else d.m[o.id] = clone(v);
    }
  }
  return d;
}

/** Cosa toccano le modifiche: tavoli, prenotazioni, ordine, zone, impostazioni. */
export function touched(ops) {
  const out = { t: new Set(), r: new Set(), ro: false, z: false, m: false };
  for (const o of ops) {
    if (o.k === 't') out.t.add(o.id);
    else if (o.k === 'r') {
      out.r.add(o.id);
      out.ro = true;
    } else if (o.k === 'mf') out.m = true;
    else if (o.k in out) out[o.k] = true;
  }
  return out;
}
