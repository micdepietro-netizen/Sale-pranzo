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

function put(object, group, values) {
  group.forEach((k, i) => {
    if (values[i] === null) delete object[k];
    else object[k] = clone(values[i]);
  });
}

/**
 * Gathered from two tabs, a change can come before the addition it was made
 * on: the addition goes back to the front.
 */
function additionFirst(steps) {
  const i = steps.findIndex((o) => !o.w && o.v && steps[0].w && steps[0].v && same(o.v, steps[0].w));
  return i > 0 ? [steps[i], ...steps.slice(0, i), ...steps.slice(i + 1)] : steps;
}

/**
 * Steps made without knowing of each other (two tabs, each with its own
 * changes) may undo one another. Keeps of them what goes on from what was done
 * before, each step with only the groups it changed; the others are set aside.
 */
function chain(steps) {
  const kept = [];
  const changed = new Set();
  let now = steps[0].w;
  let apart = false;
  for (const step of steps) {
    const { w, v } = step;
    // Added, removed or put back.
    if (!w || !v) {
      const lost = !v ? changed.size && !same(w, now) : false;
      if (lost) apart = true;
      else {
        kept.push(step);
        now = v;
      }
      continue;
    }
    // Made on something removed meanwhile.
    if (!now) {
      apart = true;
      continue;
    }
    const next = clone(now);
    // What this step found where it changed something.
    const found = clone(now);
    for (const group of fieldGroups(w, v)) {
      const key = group.join();
      const [before, after, here] = [w, v, now].map((o) => pick(o, group));
      if (same(before, after)) continue;
      if (changed.has(key) && !same(before, here) && !same(after, here)) apart = true;
      else {
        put(found, group, before);
        put(next, group, after);
        changed.add(key);
      }
    }
    kept.push({ ...step, w: found, v: next });
    now = next;
  }
  return { kept, apart };
}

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
      // A step says nothing of what it did not change.
      const changes = !same(pick(before, group), pick(v, group));
      if (!field) {
        if (!changes) continue;
        fields.set(key, (field = { group, held: [pick(before, group)] }));
      }
      if (changes) field.target = pick(v, group);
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
    put(out, group, target);
  }
  return out;
}

/**
 * What to send for one table or group: {send: value or null} or
 * {refused: true}; {} when the server has it already. Both when part of the
 * steps cannot be sent.
 */
function entity(theirs, all) {
  const { kept: steps, apart } = chain(additionFirst(all));
  const last = steps[steps.length - 1].v;
  // Gathered from two tabs, a later step may tell of an older value.
  const first = steps[0].w && clone(steps[0].w);
  if (first) for (const { group, held } of touchedFields(steps)) put(first, group, held[0]);
  const held = steps.filter((o) => o.s).map((o) => o.v);
  const known = (value) => held.some((h) => same(h, value));
  const result = () => {
    if (!last) {
      if (!theirs) return {};
      return same(theirs, first) || known(theirs) ? { send: null } : { refused: true };
    }
    if (!theirs) return !first || known(null) ? { send: last } : { refused: true };
    if (!first && (same(theirs, last) || known(theirs))) return same(theirs, last) ? {} : { send: last };
    const fields = touchedFields(steps);
    const merged = !first && !fields.length ? null : onTop(theirs, fields);
    if (!merged) return { refused: true };
    return same(merged, theirs) ? {} : { send: merged };
  };
  return apart ? { ...result(), refused: true } : result();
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

/** Whether the ids the two lists have in common are in the same order. */
function alike(a, b) {
  const shape = (list, other) => canonical(list.filter((id) => other.includes(id)));
  return shape(a, b) === shape(b, a);
}

/**
 * The order meant by the steps. A group removed by one of them keeps its place:
 * its removal may be refused. apart when a step reorders without knowing of an
 * earlier one (two tabs), which then stays.
 */
function meant(steps) {
  let out = steps[0].w;
  let moved = false;
  let apart = false;
  for (const { w, v } of steps) {
    const moves = !alike(w, v);
    if (moves && moved && !alike(w, out) && !alike(v, out)) {
      apart = true;
      continue;
    }
    const gone = out.filter((id) => !v.includes(id));
    // A step that only adds says nothing of the order of the others.
    const base = moves ? v : [...out, ...v.filter((id) => !out.includes(id))];
    out = insert(base, moves ? out : v, moves ? gone : v.filter((id) => !out.includes(id)));
    moved ||= moves;
  }
  return { last: out, moved, apart };
}

/** The order of the list: {send} or {refused, send}, new groups placed anyway. */
function order(theirs, steps) {
  const first = steps[0].w;
  const { last, moved, apart } = meant(steps);
  const added = last.filter((id) => !first.includes(id) && theirs.includes(id));
  const placed = insert(theirs, last, added);
  const done = (out) => (apart ? { ...out, refused: true } : out);
  // Moved and moved back is still refused when theirs differs: what was last
  // meant here is not what the server has.
  if (!moved || alike(theirs, last)) return done({ send: placed });
  const held = [first, ...steps.filter((o) => o.s).map((o) => o.v)];
  if (!held.some((list) => alike(list, theirs))) return { refused: true, send: placed };
  const kept = last.filter((id) => theirs.includes(id));
  return done({
    send: insert(
      kept,
      theirs,
      theirs.filter((id) => !last.includes(id)),
    ),
  });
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

  const tables = new Map(of('t').map((list) => [list[0].id, list]));
  /** Whether every table seated in the group leaves it with what is sent. */
  const frees = (group) =>
    Object.entries(doc.t).every(([id, t]) => {
      if (String(t.p) !== group) return true;
      const list = tables.get(id);
      if (!list) return false;
      const r = entity(t, list);
      return 'send' in r && String(r.send?.p) !== group;
    });

  // Groups first: what happens to them decides what their tables can do.
  const kept = new Set();
  for (const list of of('r')) {
    const { id } = list[0];
    const theirs = doc.r[id] ?? null;
    const mine = list[list.length - 1].v;
    let r = entity(theirs, list);
    // Someone seated it meanwhile: deleting it would leave that table with no group.
    if (r.send === null && !frees(id)) r = { refused: true };
    if (r.refused) {
      refuse('r', id, mine ?? list[0].w, theirs);
      if (!mine) kept.add(id);
    }
    if ('send' in r) send('r', id, theirs, r.send);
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
    if ('send' in r) {
      const group = r.send?.p;
      const lost = group != null && group !== theirs?.p && !(String(group) in result.r);
      if (!lost) send('t', id, theirs, r.send);
      else {
        refuse('r', String(group), null, null);
        // The rest of what was done to the table goes all the same.
        const rest = { ...r.send, p: theirs?.p ?? null };
        if (theirs?.pp === undefined) delete rest.pp;
        else rest.pp = theirs.pp;
        if (theirs && !same(rest, theirs)) send('t', id, theirs, rest);
      }
    }
  }

  if (of('ro').length) {
    // The groups deleted here keep their place, and the order goes before their
    // deletion: it may yet be refused when the server is read again.
    const full = [...doc.ro, ...result.ro.filter((id) => !doc.ro.includes(id))];
    const r = order(full, of('ro')[0]);
    if (r.refused) refuse('ro', undefined, null, result.ro);
    if (!same(r.send, full)) {
      const at = out.findIndex((o) => o.k === 'r' && !o.v);
      out.splice(at < 0 ? out.length : at, 0, { k: 'ro', v: r.send, w: full });
    }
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
