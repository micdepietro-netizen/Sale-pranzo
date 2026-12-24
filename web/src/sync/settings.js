// The settings of a shared evening (the m of the document), each changed by
// itself. One saved before evenings had date, limits and spacing has none of
// them: every page keeps its own values, and fills them in with the first thing
// a person does there. Never just for having opened it: two pages would answer
// each other.
import { CLEARABLE, ENTRY_KEYS, complete, entryOf } from '../state/entries.js';

const said = (m, k) => m?.[k] !== undefined && m[k] !== null;
const has = (m, k) => entryOf(m, k) !== undefined;
/** Compared as checked: a bad value counts as missing. */
const value = (m, k) => (ENTRY_KEYS.includes(k) ? entryOf(m, k) : m?.[k]) ?? null;
const differ = (a, b, k) => value(a, k) !== value(b, k);

/**
 * What to send when the screen holds mine and the server there. seen: what the
 * screen held at the last call, or null. acting: a person has changed something
 * else, or asked to save.
 *
 * @returns {{m: object, fill: object | null}} m, the settings as they should be;
 *   fill, those nobody here chose that go on an evening without them.
 */
export function outgoing(there, screen, seen, acting) {
  // Only a date is ever removed. A number of tables that the screen lacks has
  // only not been given here: it says nothing of the one of the others.
  const mine = { ...screen };
  for (const k of ENTRY_KEYS) if (!CLEARABLE.includes(k) && !said(mine, k) && said(there, k)) mine[k] = there[k];
  const chosen = (k) =>
    !ENTRY_KEYS.includes(k)
      ? differ(there, mine, k)
      : seen
        ? differ(seen, mine, k) && (!has(there, k) || differ(there, mine, k))
        : has(there, k) && differ(there, mine, k);
  const changed = [...new Set([...Object.keys(there), ...Object.keys(mine), ...ENTRY_KEYS])].some(chosen);
  const m = { ...mine };
  // A bad value of the server is not written over unless somebody changes it here.
  for (const k of ENTRY_KEYS) if (said(there, k) && !has(there, k) && !chosen(k)) m[k] = there[k];
  if (!changed && !acting) {
    for (const k of ENTRY_KEYS) if (!said(there, k)) delete m[k];
    return { m, fill: null };
  }
  // Filled in with what this page held: a change made now goes on it. No date is
  // put back on an evening that says it has none.
  const held = seen ?? mine;
  const whole = complete(there);
  const absent = ENTRY_KEYS.filter((k) => !said(there, k) && has(held, k) && !(whole && CLEARABLE.includes(k)));
  return { m, fill: absent.length ? Object.fromEntries(absent.map((k) => [k, held[k]])) : null };
}

/**
 * Whether a change of the entry k can go on settings that are theirs although
 * they do not have it: they do not say.
 */
export const unsaid = (theirs, k) => ENTRY_KEYS.includes(k) && !has(theirs, k) && !complete(theirs);

/**
 * Changes kept by an earlier version carry all the settings together: one change
 * for each that differs, after what fills an evening that had none. Nothing that
 * was changed is dropped.
 */
export function bySetting(ops) {
  return ops.flatMap((o) => {
    if (o.k !== 'm' || o.id !== undefined) return [o];
    const { w, v, s, h = [], c = [], f, fill } = o;
    const keys = [...new Set([...Object.keys(w ?? {}), ...Object.keys(v ?? {})])];
    const made = ENTRY_KEYS.some((k) => has(w, k)) ? w : v;
    const held = Object.fromEntries(ENTRY_KEYS.filter((k) => has(made, k)).map((k) => [k, made[k]]));
    const out = Object.keys(held).length ? [{ k: 'mf', v: held, w: null, f: true, fill: true }] : [];
    // Nobody here chose a setting: it was only filled in.
    if (fill) return out;
    for (const id of keys) {
      if ((w?.[id] ?? null) === (v?.[id] ?? null) && !c.includes(id)) continue;
      out.push({
        k: 'm',
        id,
        v: v?.[id] ?? null,
        w: w?.[id] ?? null,
        ...(s && { s }),
        ...(h.length && { h: h.map((m) => m?.[id] ?? null) }),
        ...(f && { f }),
      });
    }
    return out;
  });
}
