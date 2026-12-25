// Undo while editing together: a step is taken back as a change of the tables
// it changed, and of nothing the others changed since.
import { cleanSeats } from '../../tables/sides.js';
import { clone } from '../../core/clone.js';
import { applyOps, canonical } from '../../sync/doc.js';
import { fieldGroups } from '../../sync/merge.js';

/** What ops, sent on top of view, did to the tables. */
export function tableChanges(view, ops) {
  return ops.filter((o) => o.k === 't').map((o) => ({ id: o.id, before: view.t[o.id] ?? null, after: o.v }));
}

/**
 * The same for every kind of op, each change with its k. The order of the list
 * is noted whenever a group is.
 */
export function changesOf(view, ops) {
  const out = ops.map((o) =>
    o.k === 't'
      ? { k: 't', ...tableChanges(view, [o])[0] }
      : { k: o.k, id: o.id, before: (o.id === undefined ? view[o.k] : view[o.k][o.id]) ?? null, after: o.v },
  );
  if (ops.some((o) => o.k === 'r') && !ops.some((o) => o.k === 'ro')) {
    out.push({ k: 'ro', before: view.ro, after: applyOps(view, ops).ro });
  }
  return out;
}

const same = (a, b) => canonical(a) === canonical(b);

/** The fields of t that the step changed and nobody since go back. */
function restore(t, { before, after }) {
  const out = { ...t };
  for (const group of fieldGroups(before, after)) {
    if (!group.every((k) => same(t[k], after[k]))) continue;
    for (const k of group) {
      if (before[k] === undefined) delete out[k];
      else out[k] = clone(before[k]);
    }
  }
  // What goes back may not fit what others changed since.
  return cleanSeats(out);
}

/**
 * What of the step cannot be taken back because someone changed it since:
 * [{id, gone, change}].
 */
export function blocked(tables, changes) {
  const out = [];
  for (const change of changes) {
    const { id, before, after } = change;
    const t = tables.find((u) => String(u.id) === id);
    let no;
    if (!before) no = !same(t, after);
    else if (!after) no = !!t && !same(t, before);
    else if (!t) no = true;
    else {
      no = fieldGroups(before, after).some((group) =>
        group.some((k) => !same(before[k], after[k]) && !same(t[k], after[k]) && !same(t[k], before[k])),
      );
    }
    if (no) out.push({ id, gone: !t, change });
  }
  return out;
}

/** The tables as they are with the step taken back. */
export function revert(tables, changes) {
  const out = [...tables];
  for (const change of changes) {
    const { id, before, after } = change;
    const i = out.findIndex((t) => String(t.id) === id);
    if (!before) {
      if (i >= 0 && same(out[i], after)) out.splice(i, 1);
    } else if (!after) {
      if (i < 0) out.push(clone(before));
    } else if (i >= 0) out[i] = restore(out[i], change);
  }
  return out;
}

/** The zones with those the step added gone, and those it deleted back. */
function revertZones(zones, { before, after }) {
  const has = (list, zone) => list.some((z) => same(z, zone));
  const out = zones.filter((z) => !has(after, z) || has(before, z));
  return [...out, ...before.filter((z) => !has(after, z) && !has(out, z))];
}

/**
 * The list in the order of before, unless it was ordered again since. Groups
 * that before does not have go after it.
 */
function reorder(res, { before, after }) {
  const ids = res.map((r) => String(r.id));
  const common = (a, b) => a.filter((id) => b.includes(id));
  if (!same(common(ids, after), common(after, ids))) return res;
  const order = [...common(before, ids), ...ids.filter((id) => !before.includes(id))];
  return order.map((id) => res[ids.indexOf(id)]);
}

/**
 * The evening {tables, res, zones, m} with the step taken back, field by field:
 * what was changed since stays. settings are the ones the step carries.
 */
export function takeBackStep(now, changes, settings) {
  const of = (kind) => changes.filter((c) => c.k === kind);
  const tables = revert(now.tables, of('t'));
  let res = revert(now.res, of('r'));
  // A group added by the step stays while a table still has it.
  // By id: a group whose fields went back is another object, and is still in the list.
  const seated = now.res.filter((r) => !res.some((u) => u.id === r.id) && tables.some((t) => t.p === r.id));
  res = [...res, ...seated];
  for (const change of of('ro')) res = reorder(res, change);
  let { zones } = now;
  for (const change of of('z')) zones = revertZones(zones, change);
  const m = { ...now.m };
  for (const { id, before, after } of of('m')) if (settings.includes(id) && m[id] === after) m[id] = before;
  return { tables, res, zones, m };
}
