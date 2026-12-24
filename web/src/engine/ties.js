// What a fixed table brings along for a run: taken alone it would lose seats, or
// appear and vanish during service.
import { MAX_SLIDE, distance2 } from '../evening/moves.js';
import { modulesOf, placeKey } from '../tables/shape.js';
import { chainOf } from './fixed.js';

/** Whether a module of one table can slide to a module of the other. */
function within(a, b) {
  const corners = modulesOf(b);
  return modulesOf(a).some((m) => corners.some((n) => distance2(m, n) <= MAX_SLIDE ** 2));
}

/**
 * The locked records and those tied to them: the other tables of their groups,
 * and the records near them that start or end at the minute they are set up or
 * taken apart, and so on from these. A change of group on a table that stands
 * on is neither.
 * @param {object[]} records all the records of the input
 * @returns {Set<object>} the records themselves, not copies
 */
export function tiedTo(records) {
  const tied = new Set(records.filter((t) => t.lock));
  // The set grows while it is read: what is added brings along its own.
  for (const fixed of tied) {
    const minutes = chainOf(fixed, records).filter(Number.isFinite);
    const key = placeKey(fixed);
    for (const t of records) {
      if (tied.has(t)) continue;
      const sameGroup = fixed.p != null && t.p === fixed.p;
      // Another turn of the same table needs no tie: the fixed one stands for it.
      const atOnce = (minutes.includes(t.s) || minutes.includes(t.e)) && placeKey(t) !== key;
      if (sameGroup || (atOnce && within(fixed, t))) tied.add(t);
    }
  }
  return tied;
}
