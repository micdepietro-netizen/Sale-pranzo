// The settings of a shared evening (the m of the document). One saved before
// evenings had a date, limits and spacing has none of them: every page keeps its
// own values, and writes them with the first thing a person does there. Never
// just for having opened it: two pages would answer each other.
import { ENTRY_KEYS, complete } from '../state/entries.js';

const has = (m, k) => m?.[k] !== undefined && m[k] !== null;
const differ = (a, b, k) => (a?.[k] ?? null) !== (b?.[k] ?? null);

/**
 * The settings to send when the screen holds mine and the server there.
 * seen: what the screen held at the last call, or null. acting: a person has
 * changed something else, or asked to save.
 *
 * @returns {{m: object, was: object, fill: boolean}} m to send; was, what it was
 *   made on; fill when nobody here changed a setting.
 */
export function outgoing(there, mine, seen, acting) {
  const chosen = (k) =>
    !ENTRY_KEYS.includes(k)
      ? differ(there, mine, k)
      : seen
        ? differ(seen, mine, k) && (!has(there, k) || differ(there, mine, k))
        : has(there, k) && differ(there, mine, k);
  const changed = [...new Set([...Object.keys(there), ...Object.keys(mine), ...ENTRY_KEYS])].some(chosen);
  const m = { ...mine };
  const was = { ...there };
  if (!changed && !acting) {
    for (const k of ENTRY_KEYS) if (!has(there, k)) delete m[k];
  } else if (!complete(there)) {
    // Made on what this page held, not on the absence.
    const held = seen ?? mine;
    for (const k of ENTRY_KEYS) if (!has(there, k) && has(held, k)) was[k] = held[k];
  }
  return { m, was, fill: !changed };
}

/**
 * Whether a change of the entry k can go on settings that are theirs although
 * they do not have it: they do not say.
 */
export const unsaid = (theirs, k) => ENTRY_KEYS.includes(k) && !has(theirs, k) && !complete(theirs);

/** Puts in next what theirs does not say and the change carries. */
export function fill(next, theirs, mine) {
  if (complete(theirs)) return next;
  for (const k of ENTRY_KEYS) if (!has(next, k) && has(mine, k)) next[k] = mine[k];
  return next;
}
