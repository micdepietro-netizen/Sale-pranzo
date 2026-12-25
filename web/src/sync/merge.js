// Changes made while the server did not answer, checked against what it has
// now. Each one carries the value it was made on (w) besides the new one (v),
// and s when a request carried that value: the server may have it, although the
// answer was lost. h keeps such values once the change has been compared, and f
// marks what the page sends by itself. What someone else changed or deleted
// stays theirs.
import { clone } from '../core/clone.js';
import { applyOps, canonical, diff } from './doc.js';
import { unsaid } from './settings.js';

/** Fields that only make sense together. */
export const TOGETHER = [
  ['x', 'y'],
  // Set up and taken down: one time from each of two people may never stand.
  // done says that the setting up at s was carried out: it goes with s.
  ['s', 'e', 'done'],
  ['p', 'pp'],
  // The seats chosen by hand, and the group they are for.
  ['manual', 'sides', 'of'],
];

const same = (a, b) => canonical(a) === canonical(b);

/** The thing an op writes. */
export const thing = ({ k, id, v }) =>
  k === 'mf' ? `mf:${Object.keys(v).join()}` : id === undefined ? k : `${k}:${id}`;

/** The values the server may hold although no answer said so. */
const possible = ({ v, s, h }) => [...(h ?? []), ...(s ? [v] : [])];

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

/** The name of the group the steps seated a table in, as last seen. */
const groupName = (steps, group) => steps?.findLast((o) => o.g && String(o.v?.p) === String(group))?.g;

/** The fields of c, so that their groups are looked at although no value has them. */
const marks = ({ c = [] }) => Object.fromEntries(c.flatMap((key) => key.split(',')).map((key) => [key, null]));

/**
 * The field groups a step changed, c keeping those of changes merged into it
 * although they ended where they started.
 */
export function changedGroups({ k, w, v, c = [] }) {
  if (k === 'm') return same(w, v) ? c : ['v'];
  if (!w || !v) return c;
  if (k === 'ro') return same(w, v) ? c : ['ro'];
  if (k === 'z' || k === 'mf') return c;
  const groups = fieldGroups(w, v).filter((group) => !same(pick(w, group), pick(v, group)));
  return [...new Set([...c, ...groups.map((group) => group.join())])];
}

const toFront = (steps, i) => (i > 0 ? [steps[i], ...steps.slice(0, i), ...steps.slice(i + 1)] : steps);

/**
 * Gathered from two tabs, a change can come before the addition it was made
 * on: the addition goes back to the front.
 */
const additionFirst = (steps) =>
  toFront(
    steps,
    steps.findIndex((o) => !o.w && o.v && steps[0].w && steps[0].v && same(o.v, steps[0].w)),
  );

/**
 * Of zones and order, gathered from two tabs: what had already left is what
 * the others were made on.
 */
const sentFirst = (steps) =>
  toFront(
    steps,
    steps.findIndex((o) => o.s && !same(o.w, o.v) && same(o.v, steps[0].w)),
  );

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
        // Whoever added it chose all of it.
        if (!w && v) for (const group of fieldGroups(v)) changed.add(group.join());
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
    for (const group of fieldGroups(w, v, marks(step))) {
      const key = group.join();
      const [before, after, here] = [w, v, now].map((o) => pick(o, group));
      if (same(before, after) && !step.c?.includes(key)) continue;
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
  for (const step of steps) {
    const { w, v } = step;
    if (!v) continue;
    const before = w ?? last;
    last = v;
    if (!before) continue;
    for (const group of fieldGroups(before, v, marks(step))) {
      const key = group.join();
      let field = fields.get(key);
      // A step says nothing of what it did not change.
      const changes = !same(pick(before, group), pick(v, group)) || !!step.c?.includes(key);
      if (!field) {
        if (!changes) continue;
        fields.set(key, (field = { group, held: [pick(before, group)] }));
      }
      if (changes) field.target = pick(v, group);
      for (const value of possible(step)) if (value) field.held.push(pick(value, group));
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
  const held = steps.flatMap(possible);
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
  for (const { w, v } of sentFirst(steps)) {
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
  for (const { w, v, c } of steps) {
    const moves = !alike(w, v) || !!c?.length;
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
function order(theirs, steps, placedBefore) {
  const first = steps[0].w;
  const { last, moved, apart } = meant(steps);
  // One the server has already stays where it is: someone may have moved it.
  const added = last.filter((id) => !first.includes(id) && theirs.includes(id) && !placedBefore.includes(id));
  const placed = insert(theirs, last, added);
  const done = (out) => (apart ? { ...out, refused: true } : out);
  // Moved and moved back is still refused when theirs differs: what was last
  // meant here is not what the server has.
  if (!moved || alike(theirs, last)) return done({ send: placed });
  const held = [first, ...steps.flatMap(possible)];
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
 * The steps of each thing that the person meant, not those the page sent by
 * itself; with fills, also the settings it put back.
 */
function meantByThing(ops, fills = false) {
  const steps = new Map();
  for (const o of ops) steps.set(thing(o), [...(steps.get(thing(o)) ?? []), o]);
  return [...steps.values()].filter((list) => !list.every((o) => o.f && !(fills && o.fill)));
}

/**
 * What a request replaced whole, where others may have changed something: not
 * additions, removals or the order of the list, which say what is meant.
 */
export function replacing(ops) {
  return meantByThing(ops)
    .filter(([first, ...rest]) => first.k !== 'ro' && first.k !== 'm' && first.w && (rest.at(-1) ?? first).v)
    .map((list) => ({ k: list[0].k, id: list[0].id, value: list.at(-1).v }));
}

/**
 * A request was applied on before, which whoever made it had not seen. back puts
 * again the fields it did not change; unsure is what cannot be put back so: the
 * thing was removed, and the request added it again.
 */
export function overwritten(before, ops) {
  const back = [];
  const unsure = [];
  for (const list of meantByThing(ops, true)) {
    const { k, id } = list[0];
    const value = list.at(-1).v;
    if (k === 'z') {
      const meant = zones(before.z, list);
      if (!same(meant, value)) back.push({ k, v: meant, w: value, f: true });
      continue;
    }
    // A setting is written by itself: nothing else was written over with it.
    if (k === 'ro' || k === 'm' || !list[0].w || !value) continue;
    const there = before[k][id];
    if (!there) {
      unsure.push({ k, id, value });
      continue;
    }
    const changed = new Set(list.flatMap((o) => changedGroups(o)));
    const out = clone(value);
    for (const group of fieldGroups(there, value)) {
      if (changed.has(group.join()) || same(pick(there, group), pick(value, group))) continue;
      for (const key of group) {
        if (key in there) out[key] = clone(there[key]);
        else delete out[key];
      }
    }
    if (!same(out, value)) back.push({ k, ...(id !== undefined && { id }), v: out, w: value, f: true });
  }
  return { back, unsure };
}

/**
 * A request given up has reached the server after all, on top of before. It
 * stands only where nobody had touched the thing since it was made; ops put the
 * rest back, and conflicts say where.
 *
 * @param {Set<string>} done things dealt with since: nothing of it stands there
 * @param {object} [meantBefore] before, with what is still to be put back on it
 */
export function takenBack(before, ops, done, meantBefore = before) {
  const landed = applyOps(before, ops);
  const stands = ops.filter((o) => !done.has(thing(o))).map(({ k, id, v, w }) => ({ k, id, v, w }));
  const { ops: meant, conflicts } = reconcile(meantBefore, stands);
  const back = diff(landed, applyOps(meantBefore, meant)).map((o) => ({
    ...o,
    w: o.id === undefined ? landed[o.k] : (landed[o.k][o.id] ?? null),
    f: true,
  }));
  return { ops: back, conflicts };
}

/**
 * @param {object} doc what the server has
 * @param {{k: string, id?: string, v: any, w: any, s?: boolean}[]} ops in the order made
 * @returns {{ops: object[], conflicts: {k: string, id?: string, gone: boolean, mine: any, theirs: any}[]}}
 */
export function reconcile(doc, ops) {
  const steps = new Map();
  for (const o of ops) {
    const key = thing(o);
    if (!steps.has(key)) steps.set(key, []);
    steps.get(key).push({ ...o, w: o.w ?? null, v: o.v ?? null });
  }
  const of = (kind) => [...steps.values()].filter((list) => list[0].k === kind);
  const out = [];
  const conflicts = [];
  let result = doc;
  const send = (k, id, w, v) => {
    const list = steps.get(thing({ k, id }));
    // Not "gone": kept, it would let a later comparison add back what others deleted.
    const held = list?.flatMap(possible).filter((value) => k === 'm' || value !== null) ?? [];
    const group = groupName(list, v?.p);
    const op = {
      k,
      ...(id !== undefined && { id }),
      v,
      w,
      ...(held.length && { h: held.slice(-8) }),
      ...(group && { g: group }),
      ...(list?.some((o) => o.c) && { c: [...new Set(list.flatMap((o) => o.c ?? []))] }),
      ...(list?.every((o) => o.f) && { f: true }),
      ...(list?.every((o) => o.fill) && { fill: true }),
    };
    out.push(op);
    result = applyOps(result, [op]);
  };
  const refuse = (k, id, mine, theirs) => {
    const known = conflicts.find((c) => c.k === k && c.id === id);
    if (!known) conflicts.push({ k, id, gone: k !== 'm' && theirs === null, mine, theirs });
    // A later table may bring the name the first one had not.
    else known.mine ??= mine;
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
        // Gone before this page compared: its name is only on the change.
        const name = groupName(list, group);
        refuse('r', String(group), name ? { n: name } : null, null);
        // The rest of what was done to the table goes all the same.
        const rest = { ...r.send, p: theirs?.p ?? null };
        if (theirs?.pp === undefined) delete rest.pp;
        else rest.pp = theirs.pp;
        if (!theirs) {
          // Added here: it is added all the same, with no group, and said.
          send('t', id, null, rest);
          conflicts.push({ k: 't', id, gone: false, freed: true, mine: rest, theirs: null });
        } else if (!same(rest, theirs)) send('t', id, theirs, rest);
      }
    }
  }

  if (of('ro').length) {
    // A group the order does not list is shown last: it is there all the same.
    const there = [...new Set([...doc.ro, ...Object.keys(doc.r)])];
    // The groups deleted here keep their place, and the order goes before their
    // deletion: it may yet be refused when the server is read again.
    const full = [...new Set([...there, ...result.ro])];
    const r = order(full, sentFirst(of('ro')[0]), there);
    if (r.refused) refuse('ro', undefined, null, result.ro);
    if (!same(r.send, full)) {
      // After the additions, or the server would list an added group twice.
      const deletes = (o) => o.k === 'r' && !o.v;
      const at = out.findIndex(deletes);
      const rest = at < 0 ? [] : out.splice(at);
      out.push(...rest.filter((o) => !deletes(o)), { k: 'ro', v: r.send, w: full }, ...rest.filter(deletes));
    }
  }

  if (of('z').length) {
    const next = zones(doc.z, of('z')[0]);
    if (!same(next, doc.z)) send('z', undefined, doc.z, next);
  }

  // Only what was filled in gives way: it goes where none of it is there.
  for (const list of of('mf')) {
    const op = list.at(-1);
    if (Object.keys(op.v).some((key) => key in result.m)) continue;
    out.push(op);
    result = applyOps(result, [op]);
  }

  // Each setting is a thing of its own.
  const box = (value) => ({ v: value ?? null });
  for (const list of of('m')) {
    const { id } = list[0];
    const theirs = doc.m[id] ?? null;
    const mine = list.at(-1).v;
    // As of a table: two tabs may have chosen two values without knowing.
    const { kept: chosen, apart } = chain(
      list.map((o) => ({ ...o, w: box(o.w), v: box(o.v), ...(o.h && { h: o.h.map(box) }) })),
    );
    if (apart) refuse('m', id, mine, theirs);
    for (const field of touchedFields(chosen)) {
      const held = unsaid(doc.m, id) ? [...field.held, [null]] : field.held;
      const merged = onTop(box(theirs), [{ ...field, held }]);
      if (!merged) refuse('m', id, mine, theirs);
      else if (!same(merged.v ?? null, theirs)) send('m', id, theirs, merged.v ?? null);
    }
  }
  return { ops: out, conflicts };
}
