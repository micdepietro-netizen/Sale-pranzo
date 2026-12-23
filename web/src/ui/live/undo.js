// Undo while editing together: a step is taken back as a change of the tables
// it changed, and of nothing the others changed since.
import { clone } from '../../core/clone.js';
import { canonical } from '../../sync/doc.js';

/** Fields that only make sense together. */
const TOGETHER = [
  ['x', 'y'],
  ['p', 'pp'],
];

/** What ops, sent on top of view, did to the tables. */
export function tableChanges(view, ops) {
  return ops.filter((o) => o.k === 't').map((o) => ({ id: o.id, before: view.t[o.id] ?? null, after: o.v }));
}

const same = (a, b) => canonical(a) === canonical(b);

/** The fields of t that the step changed and nobody since go back. */
function restore(t, { before, after }) {
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  const groups = [...TOGETHER, ...keys.filter((k) => !TOGETHER.flat().includes(k)).map((k) => [k])];
  const out = { ...t };
  for (const group of groups) {
    if (!group.every((k) => same(t[k], after[k]))) continue;
    for (const k of group) {
      if (before[k] === undefined) delete out[k];
      else out[k] = clone(before[k]);
    }
  }
  return out;
}

/** The tables as they are with the step taken back. */
export function revert(tables, changes) {
  const out = [...tables];
  for (const change of changes) {
    const { id, before, after } = change;
    const i = out.findIndex((t) => t.id === id);
    if (!before) {
      if (i >= 0 && same(out[i], after)) out.splice(i, 1);
    } else if (!after) {
      if (i < 0) out.push(clone(before));
    } else if (i >= 0) out[i] = restore(out[i], change);
  }
  return out;
}
