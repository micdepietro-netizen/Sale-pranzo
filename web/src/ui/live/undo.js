// Undo while editing together: a step is taken back as a change of the tables
// it changed, and of nothing the others changed since.
import { clone } from '../../core/clone.js';
import { canonical } from '../../sync/doc.js';
import { fieldGroups } from '../../sync/merge.js';

/** What ops, sent on top of view, did to the tables. */
export function tableChanges(view, ops) {
  return ops.filter((o) => o.k === 't').map((o) => ({ id: o.id, before: view.t[o.id] ?? null, after: o.v }));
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
  return out;
}

/**
 * What of the step cannot be taken back because someone changed it since:
 * [{id, gone, change}].
 */
export function blocked(tables, changes) {
  const out = [];
  for (const change of changes) {
    const { id, before, after } = change;
    const t = tables.find((u) => u.id === id);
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
    const i = out.findIndex((t) => t.id === id);
    if (!before) {
      if (i >= 0 && same(out[i], after)) out.splice(i, 1);
    } else if (!after) {
      if (i < 0) out.push(clone(before));
    } else if (i >= 0) out[i] = restore(out[i], change);
  }
  return out;
}
