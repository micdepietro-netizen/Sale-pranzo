// Changes made while the server did not answer, checked against what it has
// now. Each one carries the value it was made on (w) besides the new one (v),
// and s when a request carried that value: the server may have it, although the
// answer was lost. What someone else changed or deleted stays theirs.
import { clone } from '../core/clone.js';
import { applyOps, canonical } from './doc.js';

/** Fields that only make sense together. */
export const TOGETHER = [
  ['x', 'y'],
  ['p', 'pp'],
];

const same = (a, b) => canonical(a) === canonical(b);

/** The keys of the objects, those that go together as one group. */
export function fieldGroups(...objects) {
  const keys = [...new Set(objects.flatMap((o) => Object.keys(o)))];
  const together = TOGETHER.filter((g) => g.some((k) => keys.includes(k)));
  return [...together, ...keys.filter((k) => !TOGETHER.flat().includes(k)).map((k) => [k])];
}

const pick = (object, group) => group.map((k) => object[k] ?? null);

/**
 * What the steps of one object did, field group by field group: the value the
 * first one found, the last one they left and those the server may hold.
 */
function touchedFields(steps) {
  const fields = new Map();
  let last;
  for (const { w, v, s } of steps) {
    if (!v) continue;
    const before = w ?? last;
    last = v;
    if (!before) continue;
    for (const group of fieldGroups(before, v)) {
      const key = group.join();
      let field = fields.get(key);
      if (!field) {
        if (same(pick(before, group), pick(v, group))) continue;
        fields.set(key, (field = { group, held: [pick(before, group)] }));
      }
      field.target = pick(v, group);
      if (s) field.held.push(pick(v, group));
    }
  }
  return [...fields.values()];
}

/** theirs with the fields on it, or null when one of them is no longer as here. */
function onTop(theirs, fields) {
  const out = clone(theirs);
  for (const { group, held, target } of fields) {
    const there = pick(theirs, group);
    if (same(there, target)) continue;
    if (!held.some((value) => same(value, there))) return null;
    group.forEach((k, i) => {
      if (target[i] === null) delete out[k];
      else out[k] = clone(target[i]);
    });
  }
  return out;
}

/**
 * What to send for one table or group: {send: value or null} or
 * {refused: true}; {} when the server has it already.
 */
function entity(theirs, steps) {
  const first = steps[0].w;
  const last = steps[steps.length - 1].v;
  const held = steps.filter((o) => o.s).map((o) => o.v);
  const known = (value) => held.some((h) => same(h, value));
  if (same(theirs, last)) return {};
  if (!last) return same(theirs, first) || known(theirs) ? { send: null } : { refused: true };
  if (!theirs) return !first || known(null) ? { send: last } : { refused: true };
  if (!first && known(theirs)) return { send: last };
  const fields = touchedFields(steps);
  const merged = !first && !fields.length ? null : onTop(theirs, fields);
  if (!merged) return { refused: true };
  return same(merged, theirs) ? {} : { send: merged };
}

/** Zones are only added and removed: both are done to theirs. */
function zones(theirs, steps) {
  let out = theirs;
  for (const { w, v } of steps) {
    const has = (list, zone) => list.some((z) => same(z, zone));
    out = out.filter((z) => !has(w, z) || has(v, z));
    out = [...out, ...v.filter((z) => !has(w, z) && !has(out, z))];
  }
  return out;
}

/** list with ids put after the one they follow in order. */
function insert(list, order, ids) {
  const out = list.filter((id) => !ids.includes(id));
  for (const id of order) {
    if (!ids.includes(id)) continue;
    let i = order.indexOf(id) - 1;
    while (i >= 0 && !out.includes(order[i])) i--;
    out.splice(i < 0 ? 0 : out.indexOf(order[i]) + 1, 0, id);
  }
  return out;
}

/** The order of the list: {send} or {refused, send}, new groups placed anyway. */
function order(theirs, steps) {
  const first = steps[0].w;
  const last = steps[steps.length - 1].v;
  const common = first.filter((id) => theirs.includes(id) && last.includes(id));
  const shape = (list) => canonical(list.filter((id) => common.includes(id)));
  const added = last.filter((id) => !first.includes(id) && theirs.includes(id));
  const placed = insert(theirs, last, added);
  if (shape(last) === shape(first) || shape(theirs) === shape(last)) return { send: placed };
  const held = [first, ...steps.filter((o) => o.s).map((o) => o.v)];
  if (!held.some((list) => shape(list) === shape(theirs))) return { refused: true, send: placed };
  const kept = last.filter((id) => theirs.includes(id));
  return {
    send: insert(
      kept,
      theirs,
      theirs.filter((id) => !last.includes(id)),
    ),
  };
}

/**
 * @param {object} doc what the server has
 * @param {{k: string, id?: string, v: any, w: any, s?: boolean}[]} ops in the order made
 * @returns {{ops: object[], conflicts: {k: string, id?: string, gone: boolean, mine: any, theirs: any}[]}}
 */
export function reconcile(doc, ops) {
  const steps = new Map();
  for (const o of ops) {
    const key = o.id === undefined ? o.k : `${o.k}:${o.id}`;
    if (!steps.has(key)) steps.set(key, []);
    steps.get(key).push({ ...o, w: o.w ?? null, v: o.v ?? null });
  }
  const of = (kind) => [...steps.values()].filter((list) => list[0].k === kind);
  const out = [];
  const conflicts = [];
  let result = doc;
  const send = (k, id, w, v) => {
    const op = { k, ...(id !== undefined && { id }), v, w };
    out.push(op);
    result = applyOps(result, [op]);
  };
  const refuse = (k, id, mine, theirs) => {
    if (!conflicts.some((c) => c.k === k && c.id === id)) {
      conflicts.push({ k, id, gone: theirs === null, mine, theirs });
    }
  };

  // Groups first: what happens to them decides what their tables can do.
  const kept = new Set();
  for (const list of of('r')) {
    const { id } = list[0];
    const theirs = doc.r[id] ?? null;
    const mine = list[list.length - 1].v;
    const r = entity(theirs, list);
    if (r.refused) {
      refuse('r', id, mine ?? list[0].w, theirs);
      if (!mine) kept.add(id);
    } else if ('send' in r) send('r', id, theirs, r.send);
  }

  for (const list of of('t')) {
    const { id } = list[0];
    const theirs = doc.t[id] ?? null;
    const mine = list[list.length - 1].v;
    // A group that could not be deleted keeps its tables.
    const steady = list.map((o) =>
      o.v && o.w && o.v.p == null && o.w.p != null && kept.has(String(o.w.p))
        ? { ...o, v: { ...o.v, p: o.w.p, pp: o.w.pp } }
        : o,
    );
    const r = entity(theirs, steady);
    if (r.refused) refuse('t', id, mine ?? list[0].w, theirs);
    else if ('send' in r) {
      const group = r.send?.p;
      const lost = group != null && group !== theirs?.p && !(String(group) in result.r);
      if (lost) refuse('r', String(group), null, null);
      else send('t', id, theirs, r.send);
    }
  }

  if (of('ro').length) {
    const r = order(result.ro, of('ro')[0]);
    if (r.refused) refuse('ro', undefined, null, result.ro);
    if (!same(r.send, result.ro)) send('ro', undefined, result.ro, r.send);
  }

  if (of('z').length) {
    const next = zones(doc.z, of('z')[0]);
    if (!same(next, doc.z)) send('z', undefined, doc.z, next);
  }

  if (of('m').length) {
    // Each setting is a thing of its own.
    const next = { ...doc.m };
    const settings = of('m')[0];
    for (const field of touchedFields(settings)) {
      const merged = onTop(doc.m, [field]);
      const [key] = field.group;
      if (!merged) refuse('m', key, field.target[0], doc.m[key]);
      else next[key] = merged[key];
    }
    if (!same(next, doc.m)) send('m', undefined, doc.m, next);
  }
  return { ops: out, conflicts };
}
