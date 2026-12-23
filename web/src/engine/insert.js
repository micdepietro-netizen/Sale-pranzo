// One more reservation, while the customer is on the phone: whether the group
// fits at its time without moving anyone, or else which nearest times would do.
// Tried in this order: the tables it has already, the free time of another one,
// a new table set up before opening, reshape, and last a new table that leaves
// the reserved aisle out.
import { hhmm } from '../core/format.js';
import { checkEvening } from '../evening/check.js';
import { interval } from '../evening/timeline.js';
import { groupOf } from './chains.js';
import { byPlace, chairCounter, onOwn, placeOf, reused } from './existing.js';
import { newTables, spaceOf } from './newtable.js';

// The other times offered: minutes apart, minutes from the one asked, how many.
const STEP = 5;
const REACH = 90;
const ANSWERS = 2;

/** A warning that starts with the name of a table: those are compared by record. */
const OF_TABLE = /^([SRQ]\d+|\?): /;
/** A warning without the name of the other table at its end ("verso Q3", "a Q2"). */
const unnamed = (text) => text.replace(/ (?:[SRQ]\d+|\?)$/, '');

/**
 * Whether checkEvening gives no warning for a list that the evening without the
 * group did not have already. That evening is checked only when it is needed.
 */
function judge(base, others, env, sim, limits) {
  let known = null;
  const textsByPlace = (tables, byTable) => {
    const out = new Map();
    tables.forEach((t, i) => {
      const texts = out.get(placeOf(t)) ?? new Set();
      byTable[i].forEach((m) => texts.add(unnamed(m)));
      out.set(placeOf(t), texts);
    });
    return out;
  };
  return (tables, reservations) => {
    const { warnings, byTable } = checkEvening(tables, reservations, env, sim, limits);
    if (!warnings.length) return true;
    if (!known) {
      const before = checkEvening(base, others, env, sim, limits);
      known = { warnings: new Set(before.warnings), places: textsByPlace(base, before.byTable) };
    }
    return (
      warnings.every((w) => OF_TABLE.test(w) || known.warnings.has(w)) &&
      byTable.every((texts, i) => texts.every((m) => known.places.get(placeOf(tables[i]))?.has(unnamed(m))))
    );
  };
}

/**
 * Whether one more reservation fits. Inputs are not changed.
 * @param {object[]} tables the records of the evening; those of the same reservation are freed first
 * @param {{id:number,n:string,p:number,t:string}} reservation as in input.reservations
 * @param {{reservations:object[],env:object,sim:{open:string,reset:number|string},
 *   limits:{stock:number|null,maxMoves:number|null},reshape?:Function}} input as for planEvening;
 *   reshape(group, tables, {env, sim, limits, space, counter}) returns the new records or null,
 *   and leaves space as it found it: the same one serves every time tried. Its tables come
 *   without those only this reservation had.
 * @returns {{tables:object[]|null,times:string[]}} the new records, or null and the nearest times that would work
 */
export function fitGroup(tables, reservation, input) {
  const { sim, limits, reshape } = input;
  const asked = groupOf(reservation, sim);
  if (!asked) return { tables: null, times: [] };

  const others = input.reservations.filter((r) => r.id !== reservation.id);
  const byId = new Map(others.map((r) => [r.id, r]));
  const env = { ...input.env, resById: (id) => byId.get(id) };
  const groups = new Map(others.map((r) => [r.id, interval(r, sim)]));
  const freed = tables.map((t) => (t.p === reservation.id ? { ...t, p: null } : t));
  const there = { tables: freed, places: byPlace(freed), chairs: chairCounter(freed, env), groups, p: env.p };
  const accepts = judge(freed, others, env, sim, limits);
  const before = [...byPlace(tables).values()];
  const mine = before.filter((place) => place.some((t) => t.p === reservation.id)).map(([t]) => placeOf(t));
  // For new tables, one that only the reservation had goes back to the stock, unless fixed.
  const alone = new Set(
    before.filter((place) => place.every((t) => t.p === reservation.id && !t.lock)).map(([t]) => placeOf(t)),
  );
  const kept = freed.filter((t) => !alone.has(placeOf(t)));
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
    if (!found && reshape) {
      space ??= spaceOf(kept, env, 4);
      const list = reshape(group, kept, { env, sim, limits, space, counter });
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
