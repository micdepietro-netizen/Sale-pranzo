// The server of the model: the rules of server/ (serate.Doc, the live hub), and
// the history of every field, so that overwritten and lost work can be told.
import { ENTRY_KEYS } from '../../../src/state/entries.js';
import { applyOps, canonical, emptyDoc } from '../../../src/sync/doc.js';

export const NONE = 'none';

/**
 * A document as independent fields: "table id|place" and so on. A table or a
 * group that is not there has the single field "has" false.
 */
export function fields(doc) {
  const out = new Map();
  for (const [id, t] of Object.entries(doc.t)) {
    out.set(`t ${id}|has`, 'true');
    out.set(`t ${id}|place`, canonical([t.x, t.y]));
    out.set(`t ${id}|times`, canonical([t.s ?? null, t.e ?? null, t.done ?? null]));
    out.set(`t ${id}|rot`, canonical(t.rot));
    out.set(`t ${id}|group`, canonical([t.p ?? null, t.pp ?? null]));
  }
  for (const [id, r] of Object.entries(doc.r)) {
    out.set(`r ${id}|has`, 'true');
    out.set(`r ${id}|name`, canonical(r.n));
    out.set(`r ${id}|size`, canonical(r.p));
    out.set(`r ${id}|arr`, canonical(r.arr ?? null));
    out.set(`r ${id}|left`, canonical(r.left ?? null));
  }
  for (const zone of doc.z) out.set(`z ${canonical(zone)}|has`, 'true');
  for (const key of ['doors', 'party', 'merge']) out.set(`m ${key}|on`, canonical(!!doc.m[key]));
  for (const key of ENTRY_KEYS) out.set(`m ${key}|on`, canonical(doc.m[key] ?? null));
  out.set('ro|order', canonical(doc.ro));
  return out;
}

/** The value a field has in the map; a missing table, group or zone is false. */
export const valueOf = (map, key) => map.get(key) ?? (key.endsWith('|has') ? 'false' : NONE);

/** Order of the ids the two lists have in common. */
export const sameOrder = (a, b) => {
  const [x, y] = [JSON.parse(a), JSON.parse(b)];
  return canonical(x.filter((id) => y.includes(id))) === canonical(y.filter((id) => x.includes(id)));
};

/** The fields that a change from one document to another writes. */
export function written(before, after) {
  const [a, b] = [fields(before), fields(after)];
  const out = [];
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const [from, to] = [valueOf(a, key), valueOf(b, key)];
    if (from === to) continue;
    // Of a table or a group that appears or goes, only that is said.
    if (!key.endsWith('|has') && to === NONE) continue;
    if (key === 'ro|order' && sameOrder(from, to)) continue;
    out.push({ key, from, to });
  }
  return out;
}

export class Server {
  serate = new Map();
  /** Open update channels: {send(msg)}. */
  channels = new Set();
  presence = new Map();

  broadcast(msg) {
    for (const c of this.channels) c.send(JSON.stringify(msg));
  }

  list() {
    return [...this.serate.values()].map(({ name, by }) => ({ name, by, savedAt: 1 }));
  }

  get(name) {
    const s = this.serate.get(name);
    return s ? structuredClone(s) : null;
  }

  /** onWrite(name, before, after, seq) sees every change before it is stored, and stamps it. */
  put({ name, doc, keep, client, by }, onWrite) {
    const old = this.serate.get(name);
    if (old && keep) return { ok: true, seq: old.seq, kept: true };
    const seq = (old?.seq || 0) + 1;
    const next = { ...emptyDoc(), ...structuredClone(doc) };
    const stamp = onWrite?.(name, old?.doc || emptyDoc(), next, seq);
    this.serate.set(name, { name, seq, by, doc: next, stamp });
    this.broadcast({ type: 'replace', name, seq, from: client });
    this.broadcast({ type: 'list', list: this.list() });
    return { ok: true, seq, kept: false };
  }

  ops({ name, ops, client, by }, onWrite) {
    const s = this.serate.get(name);
    if (!s) return null;
    const next = applyOps(s.doc, ops);
    const seq = s.seq + 1;
    const stamp = onWrite?.(name, s.doc, next, seq);
    Object.assign(s, { doc: next, seq, by, stamp });
    this.broadcast({ type: 'ops', name, seq, ops, from: client });
    return { ok: true, seq };
  }

  remove(name) {
    this.serate.delete(name);
    this.broadcast({ type: 'deleted', name });
    this.broadcast({ type: 'list', list: this.list() });
  }

  setPresence(p) {
    this.presence.set(p.client, p);
    this.broadcast({ type: 'presence', list: [...this.presence.values()] });
  }
}
