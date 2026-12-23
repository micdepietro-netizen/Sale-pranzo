// One more reservation, while the customer is on the phone: whether the group
// fits at its time without moving anyone seated, or else which nearest times
// would do. Tried in this order: the tables it has already, the free time of
// another one, a new table set up before opening, free tables joined or split
// during service, and last a new table that leaves the reserved aisle out.
import { hhmm } from '../core/format.js';
import { checkEvening } from '../evening/check.js';
import { interval } from '../evening/timeline.js';
import { placeKey } from '../tables/shape.js';
import { groupOf } from './chains.js';
import { byPlace, chairCounter, onOwn, reused } from './existing.js';
import { newWarnings, textsOf } from './judge.js';
import { newTables } from './newtable.js';
import { LEAN } from './place.js';
import { reshapeFor } from './reshape.js';
import { Space } from './space.js';

// The other times offered: minutes apart, minutes from the one asked, how many.
const STEP = 5;
const REACH = 90;
const ANSWERS = 2;

/**
 * Whether checkEvening gives no warning for a list that the evening without the
 * group did not have already. That evening is checked only when it is needed.
 */
function judge(base, others, env, sim, limits) {
  let known = null;
  // By place: the records of a table change from one list to another.
  const textsByPlace = (tables, byTable) => {
    const out = new Map();
    tables.forEach((t, i) => {
      out.set(placeKey(t), new Set([...(out.get(placeKey(t)) ?? []), ...textsOf(byTable[i])]));
    });
    return out;
  };
  return (tables, reservations) => {
    const now = checkEvening(tables, reservations, env, sim, limits);
    if (!now.warnings.length) return true;
    if (!known) {
      const before = checkEvening(base, others, env, sim, limits);
      known = { before, places: textsByPlace(base, before.byTable) };
    }
    const { records, general } = newWarnings(now, known.before, (i) => known.places.get(placeKey(tables[i])));
    return !records.length && !general;
  };
}

/**
 * Whether one more reservation fits. Inputs are not changed.
 * @param {object[]} tables the records of the evening; those of the same reservation are freed first
 * @param {{id:number,n:string,p:number,t:string}} reservation as in input.reservations
 * @param {{reservations:object[],env:object,sim:{open:string,reset:number|string},
 *   limits:{stock:number|null,maxMoves:number|null}}} input as for planEvening. Free tables are
 *   joined or split (reshapeFor) once for the time asked and once for each other time tried, at
 *   most 1 + 2 * REACH / STEP = 37 times; fixed tables and those only this reservation had are
 *   not used for it.
 * @returns {{tables:object[]|null,times:string[]}} the new records, or null and the nearest times that would work
 */
export function fitGroup(tables, reservation, input) {
  const { sim, limits } = input;
  const asked = groupOf(reservation, sim);
  if (!asked) return { tables: null, times: [] };

  const others = input.reservations.filter((r) => r.id !== reservation.id);
  const byId = new Map(others.map((r) => [r.id, r]));
  const env = { ...input.env, resById: (id) => byId.get(id) };
  const groups = new Map(others.map((r) => [r.id, interval(r, sim)]));
  const freed = tables.map((t) => (t.p === reservation.id ? { ...t, p: null } : t));
  // The places where the reservation is the own group of a fixed table.
  const fixedOwn = new Set(tables.filter((t) => t.lock && t.p === reservation.id).map(placeKey));
  const there = { tables: freed, places: byPlace(freed), chairs: chairCounter(freed, env), groups, fixedOwn, p: env.p };
  const accepts = judge(freed, others, env, sim, limits);
  const before = [...byPlace(tables).values()];
  const mine = before.filter((place) => place.some((t) => t.p === reservation.id)).map(([t]) => placeKey(t));
  // For new tables, one that only the reservation had goes back to the stock, unless fixed.
  const alone = new Set(
    before.filter((place) => place.every((t) => t.p === reservation.id && !t.lock)).map(([t]) => placeKey(t)),
  );
  const kept = freed.filter((t) => !alone.has(placeKey(t)));
  const counter = { n: 0 };
  let space = null;

  /** The first list of the ways that passes the checks, for the group as booked in r. */
  function attempt(r, group, anew) {
    byId.set(r.id, r);
    const all = [...others, r];
    const first = (lists) => {
      for (const list of lists) if (accepts(list, all)) return list;
      return null;
    };
    let added = null;
    let found = first(onOwn(there, mine, group)) ?? first(reused(there, group));
    if (!found && anew) {
      added = newTables(kept, group, env, limits.stock);
      found = first(added.clear());
    }
    if (!found) {
      // Empty between two calls: the same one serves every time tried.
      space ??= new Space(env, LEAN);
      const list = reshapeFor(group, kept, { env, sim, limits, space, counter });
      found = first(list ? [list] : []);
    }
    if (!found && added) found = first(added.squeezed());
    return found;
  }

  const found = attempt(reservation, asked, true);
  if (found) return { tables: found, times: [] };
  // A group that is already here has no other time to be offered.
  if (reservation.arr != null || reservation.left != null) return { tables: null, times: [] };
  const [booked, open] = [reservation.t, sim.open].map((t) => interval({ t }, sim).from);
  const times = [];
  for (let d = STEP; d <= REACH && times.length < ANSWERS; d += STEP) {
    // The later of two equally near times first.
    for (const at of [booked + d, booked - d]) {
      if (at < open || times.length === ANSWERS) continue;
      const r = { ...reservation, t: hhmm(at) };
      // New tables are not tried again: they would go to the same places.
      if (attempt(r, groupOf(r, sim), false)) times.push(r.t);
    }
  }
  return { tables: null, times };
}
