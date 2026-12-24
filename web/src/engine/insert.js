// One more reservation, while the customer is on the phone: whether the group
// fits at its time without moving anyone seated, or else which nearest times
// would do. Tried in this order: the tables it has already, the free time of
// another one, a new table set up before opening, free tables joined or split
// during service, a new table that leaves the reserved aisle out and, when none
// of these has a place, a table against the wall (wall.js). From the opening on
// no table comes from storage.
import { analyze } from '../checks/analyze.js';
import { hhmm } from '../core/format.js';
import { checkEvening } from '../evening/check.js';
import { opening, presence } from '../evening/now.js';
import { interval, moments } from '../evening/timeline.js';
import { accessWidth, seatGap } from '../plan/rules.js';
import { placeKey } from '../tables/shape.js';
import { groupOf } from './chains.js';
import { asDone, restored } from './done.js';
import { byPlace, chairCounter, onOwn, reused } from './existing.js';
import { newWarnings, textsOf } from './judge.js';
import { LEAN } from './lean.js';
import { newTables } from './newtable.js';
import { reshapeFor } from './reshape.js';
import { Space } from './space.js';
import { wallTables } from './wall.js';

// The other times offered: minutes apart, minutes from the one asked, how many.
const STEP = 5;
const REACH = 90;
const ANSWERS = 2;
// Lists checked in full for one question: an edit that changes what is asked of
// the heads can need 20 of them. After these every list is refused.
const CHECKS = 30;
// Work charged for a list checked, as the search charges it (prove.js).
const CHECKED = 20000;

/**
 * Whether checkEvening gives no warning for a list that the evening without the
 * group did not have already. That evening is checked only when it is needed.
 * With `added`, for a list with new tables, one that cuts an aisle is refused
 * after looking at the tables of its first moment, without a full check.
 */
function judge(base, others, env, sim, limits, most = CHECKS, layouts = new Map()) {
  let known = null;
  let left = most;
  const check = (list, reservations) => checkEvening(list, reservations, env, sim, limits, layouts);
  // By place: the records of a table change from one list to another.
  const textsByPlace = (tables, byTable) => {
    const out = new Map();
    tables.forEach((t, i) => {
      out.set(placeKey(t), new Set([...(out.get(placeKey(t)) ?? []), ...textsOf(byTable[i])]));
    });
    return out;
  };
  // The tables of one moment, all free, and what analyze says of the room with them.
  const standing = (tables, { idx }) => idx.map((i) => ({ ...tables[i], p: null }));
  const messages = (list) => analyze(list, env).msgs;
  let usual = null;
  // Once for each layout of the room: analyze reads nothing else of free tables.
  const usually = () => {
    const layouts = new Map(
      moments(base)
        .map((moment) => standing(base, moment))
        .map((l) => [l.map(placeKey).join(), l]),
    );
    return new Set([...layouts.values()].flatMap(messages));
  };
  // Those messages are among the general ones of the full check: one that the
  // evening without the group never has is enough to refuse.
  const cuts = (tables) => {
    const msgs = messages(standing(tables, moments(tables)[0]));
    if (!msgs.length) return false;
    usual ??= usually();
    return msgs.some((m) => !usual.has(m));
  };
  const accepts = (tables, reservations, added) => {
    if (!left || (added && cuts(tables))) return false;
    left--;
    const now = check(tables, reservations);
    if (!now.warnings.length) return true;
    if (!known) {
      const before = check(base, others);
      known = { before, places: textsByPlace(base, before.byTable) };
    }
    const { records, general } = newWarnings(now, known.before, (i) => known.places.get(placeKey(tables[i])));
    return !records.length && !general;
  };
  accepts.checked = () => most - left;
  return accepts;
}

/**
 * Whether one more reservation fits. Inputs are not changed.
 * @param {object[]} tables the records of the evening; those of the same reservation are freed first
 * @param {{id:number,n:string,p:number,t:string}} reservation as in input.reservations
 * @param {{reservations:object[],env:object,sim:{open:string,reset:number|string},now?:number|null,
 *   limits:{stock:number|null,maxMoves:number|null}}} input as for planEvening. Free tables are
 *   joined or split (reshapeFor) once for the time asked and once for each other time tried,
 *   except where the call would repeat one that found nothing; fixed tables and those only
 *   this reservation had are not used for it. A question checks at most
 *   CHECKS lists in full, the evening without the group apart, and builds at most two
 *   Spaces, three when the side passage is wider than the gap. The wall adds one
 *   reshapeFor and at most 12 new tables to check, within the same CHECKS.
 *   With now, the present minute: nothing moves in the past, a group already at
 *   its table only keeps it, times before now are not offered, and from the
 *   opening on no table comes from storage.
 * @returns {{tables:object[]|null,times:string[],wall?:boolean}} the new records, or null and the
 *   nearest times that would work; wall: the new table is against the wall
 */
export function fitGroup(tables, reservation, input) {
  const { tables: found, times, wall } = fit(tables, reservation, input);
  return { tables: found, times, ...(wall && { wall }) };
}

/**
 * fitGroup with what keep.js and live.js ask for besides.
 * @param {object} [how]
 * @param {string[]} [how.own] places the reservation had, tried first; those of its records if not given
 * @param {boolean} [how.times] whether to look for other times
 * @param {'all'|'plain'|'wall'|'own'} [how.ways] plain leaves the wall out, wall tries only that,
 *   own only the places of `own`
 * @param {number} [how.checks] the most lists checked in full, CHECKS if not given
 * @param {Map<string,object>} [how.layouts] as for checkEvening: those one call shares among its questions
 * @returns {{tables:object[]|null,times:string[],wall?:boolean,work:number,checks:number}}
 */
export function fit(tables, reservation, input, how = {}) {
  const ready = asDone(input, tables);
  const answer = fitted(ready?.tables ?? tables, reservation, input, how);
  return ready ? restored(answer, ready.restore) : answer;
}

/** fit on records without moves marked as done to read (done.js). */
function fitted(tables, reservation, input, { own, times: other = true, ways = 'all', checks, layouts }) {
  const { limits, now = null } = input;
  const sim = now == null ? input.sim : { ...input.sim, now };
  const asked = groupOf(reservation, sim);
  if (!asked) return { tables: null, times: [], work: 0 };
  // Once the room is open nothing more is carried in or out of it.
  const serving = now != null && now >= opening(sim);
  const has = tables.some((t) => t.p === reservation.id);
  // A group at its table stays where it is.
  const seated = now != null && has && presence(reservation, sim, now) === 'here';

  const others = input.reservations.filter((r) => r.id !== reservation.id);
  const byId = new Map(others.map((r) => [r.id, r]));
  const env = { ...input.env, resById: (id) => byId.get(id) };
  const groups = new Map(others.map((r) => [r.id, interval(r, sim)]));
  const freed = tables.map((t) => (t.p === reservation.id ? { ...t, p: null } : t));
  // The places where the reservation is the own group of a fixed table.
  const fixedOwn = new Set(tables.filter((t) => t.lock && t.p === reservation.id).map(placeKey));
  const there = { tables: freed, places: byPlace(freed), chairs: chairCounter(freed, env), groups, fixedOwn, p: env.p };
  const accepts = judge(freed, others, env, sim, limits, checks, layouts);
  const before = [...byPlace(tables).values()];
  const mine = own ?? before.filter((place) => place.some((t) => t.p === reservation.id)).map(([t]) => placeKey(t));
  // For new tables, one that only the reservation had goes back to the stock, unless fixed.
  const alone = new Set(
    serving
      ? []
      : before.filter((place) => place.every((t) => t.p === reservation.id && !t.lock)).map(([t]) => placeKey(t)),
  );
  const kept = freed.filter((t) => !alone.has(placeKey(t)));
  const counter = { n: 0 };
  // The new tables of the time asked, and then their Space, emptied.
  let added = null;
  let space = null;
  // The minutes at which reshapeFor may join tables: those where one becomes ready.
  const held = kept.map((t) => groups.get(t.p)).filter(Boolean);
  const first = Math.min(...held.map((time) => time.from));
  const readyAt = [...new Set([...held.map((time) => time.ready), ...(serving ? [now] : [])])].filter(
    (at) => (at >= first || serving) && !(at < now),
  );
  // Of the changes of the tables, reshapeFor sees those while the group is seated.
  const changes = [...new Set(kept.flatMap((t) => [t.s, t.e]))].filter(Number.isFinite);
  const ctx = { env, sim, limits, counter };
  // The calls that found nothing: how many of those minutes, and which changes.
  const failed = new Set();

  /** The first list of the ways that passes the checks, for the group as booked in r. */
  function attempt(r, group, anew) {
    byId.set(r.id, r);
    const all = [...others, r];
    const firstPassing = (lists, fresh) => {
      for (const list of lists) if (accepts(list, all, fresh)) return list;
      return null;
    };
    let found = firstPassing(onOwn(there, mine, group));
    if (seated) return found;
    found ??= firstPassing(reused(there, group));
    if (!found && anew && !serving) {
      added = newTables(kept, group, env, limits.stock);
      found = firstPassing(added.clear(), true);
      // A side passage wider than the gap leaves places nobody can reach: once
      // more with that much between all the tables.
      const wide = accessWidth(env.p);
      if (!found && wide > seatGap(env.p)) {
        found = firstPassing(newTables(kept, group, env, limits.stock, wide).clear(), true);
      }
    }
    const minutes = readyAt.filter((at) => at <= group.from).length;
    const call = [minutes, ...changes.filter((at) => at >= group.from && at < group.ready)].join();
    // Equal in both, the call is the same: what found nothing finds nothing again.
    if (!found && minutes && !failed.has(call)) {
      // Empty between two calls: the same one serves every time tried.
      space ??= added ? added.emptied() : new Space(env, LEAN);
      const list = reshapeFor(group, kept, { ...ctx, space });
      if (list) found = firstPassing([list]);
      else failed.add(call);
    }
    if (!found && anew && !serving) found = firstPassing(added.squeezed(), true);
    return found;
  }

  /** A table against the wall: a new one before opening, else free ones slid there. */
  function onWall() {
    if (seated) return null;
    byId.set(reservation.id, reservation);
    const all = [...others, reservation];
    if (!serving) {
      for (const list of wallTables(asked, kept, env, limits.stock)) if (accepts(list, all, true)) return list;
    }
    const list = reshapeFor(asked, kept, { ...ctx, space: space ?? new Space(env, LEAN), wall: true });
    return list && accepts(list, all) ? list : null;
  }

  const answer = (found, times = [], wall = false) => ({
    tables: found,
    times,
    ...(wall && { wall }),
    work: counter.n + CHECKED * accepts.checked(),
    checks: accepts.checked(),
  });
  if (ways === 'own') {
    byId.set(reservation.id, reservation);
    const all = [...others, reservation];
    return answer([...onOwn(there, mine, asked)].find((list) => accepts(list, all)) ?? null);
  }
  if (ways !== 'wall') {
    const found = attempt(reservation, asked, true);
    if (found) return answer(found);
  }
  if (ways !== 'plain') {
    const found = onWall();
    if (found) return answer(found, [], true);
  }
  // A group that is already here has no other time to be offered.
  if (!other || seated || reservation.arr != null || reservation.left != null) return answer(null);
  const booked = interval({ t: reservation.t }, sim).from;
  // An opening time that cannot be read is no lower limit.
  const open = interval({ t: sim.open }, sim)?.from ?? 0;
  const times = [];
  for (let d = STEP; d <= REACH && times.length < ANSWERS; d += STEP) {
    // The later of two equally near times first.
    for (const at of [booked + d, booked - d]) {
      if (at < open || at < now || times.length === ANSWERS) continue;
      const r = { ...reservation, t: hhmm(at) };
      // New tables are not tried again: they would go to the same places.
      if (attempt(r, groupOf(r, sim), false)) times.push(r.t);
    }
  }
  return answer(null, times);
}
