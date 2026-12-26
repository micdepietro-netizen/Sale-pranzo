// One more reservation, while the customer is on the phone: whether the group
// fits at its time without moving anyone seated, or else which nearest times
// would do. Tried in this order: the tables it has already, the free time of
// another one, a new table set up before service, free tables joined or split,
// during service one new table (or, for a divided group, as many tables as it
// asked for), a new table that leaves the reserved aisle out
// and, when none of these has a place, a table against the wall (wall.js). During
// service (evening/now.js) storage gives only what those in the room cannot.
import { inService, opening, presence } from '../evening/now.js';
import { interval } from '../evening/timeline.js';
import { split } from '../layout/specs.js';
import { ROOMS } from '../plan/rooms.js';
import { accessWidth, roomGroup, seatGap } from '../plan/rules.js';
import { placeKey } from '../tables/shape.js';
import { plain } from '../tables/sides.js';
import { groupOf } from './chains.js';
import { ANALYZE_WORK, CHECK_WORK, SPACE_WORK, judge } from './accepts.js';
import { asDone, restored } from './done.js';
import { byPlace, chairCounter, onOwn, reused } from './existing.js';
import { LEAN } from './lean.js';
import { newTables } from './newtable.js';
import { reshapeFor } from './reshape.js';
import { Space } from './space.js';
import { nearTimes } from './times.js';
import { wallTables } from './wall.js';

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
 *   Spaces, three when the side passage is wider than the gap, during service one
 *   more, and for a divided group a few more. The wall adds one
 *   reshapeFor and at most 12 new tables to check, within the same CHECKS. The other times
 *   have their own ceilings (otherTimes).
 *   With now, the present minute: nothing moves in the past, a group already at
 *   its table only keeps it and times before now are not offered. During service
 *   a group gets at most one table from storage, a divided one those it asked
 *   for, and one late and not marked arrived takes what of the room is free now.
 * @returns {{tables:object[]|null,times:string[],wall?:boolean}} the new records, or null;
 *   wall: the new table is against the wall. Without a table, or with one only against the
 *   wall, times are the nearest one before and after with a table away from the wall (times.js)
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
 * @param {object[]} [how.held] the records that say which seats chosen by hand are the reservation's,
 *   when those passed no longer name it (live.js, keep.js); else input.held, else those passed
 * @returns {{tables:object[]|null,times:string[],wall?:boolean,work:number,checks:number}}
 */
export function fit(tables, reservation, input, how = {}) {
  const ready = asDone(input, tables);
  const answer = fitted(ready?.tables ?? tables, reservation, input, how);
  const out = ready ? restored(answer, ready.restore) : answer;
  if (how.times !== false && (!out.tables || out.wall)) {
    const search = otherTimes(tables, reservation, input);
    let step = search.next();
    while (!step.done) step = search.next();
    out.times = step.value?.times ?? [];
  }
  return out;
}

/**
 * The second question of a group that has no table at its time, or only against
 * the wall: the nearest times with a table. It pauses after each time tried.
 * @returns {Generator<null,{times:string[],complete:boolean}|null>} as nearTimes; null when
 *   there is no other time to offer: unreadable, or a group already here or gone
 */
export function* otherTimes(tables, reservation, input) {
  const ready = asDone(input, tables);
  const records = ready?.tables ?? tables;
  const question = prepare(records, reservation, input, {});
  if (!question || question.seated || reservation.arr != null || reservation.left != null) return null;
  const { sim, now, others, accepts, attempt, work } = question;
  const evening = { others, tables: records, sim, now };
  return yield* nearTimes(reservation, evening, {
    // New tables are not tried: they stand all evening, so the time does not change their places.
    try: (r) => {
      accepts.renew();
      return !!attempt(r, groupOf(r, sim), false);
    },
    accepts: (r) => {
      const answer = fit(tables, r, input, { times: false, ways: 'plain' });
      return { found: !!answer.tables, work: answer.work };
    },
    work,
  });
}

/** What one question on these records works with; null when the group cannot be read. */
function prepare(tables, reservation, input, { own, checks, layouts, held: theirs = input.held ?? tables }) {
  const { limits, now = null } = input;
  const sim = now == null ? input.sim : { ...input.sim, now };
  const asked = groupOf(reservation, sim);
  if (!asked) return null;
  // As the run found the room: what it seats on the way does not start service.
  const serving = inService(theirs, input.reservations, sim, now);
  // From the opening on free tables may be joined now.
  const open = now != null && now >= opening(sim);
  const has = tables.some((t) => t.p === reservation.id);
  // A group at its table stays where it is.
  const seated = now != null && has && presence(reservation, sim, now) === 'here';

  const others = input.reservations.filter((r) => r.id !== reservation.id);
  const byId = new Map(others.map((r) => [r.id, r]));
  const env = { ...input.env, resById: (id) => byId.get(id) };
  const groups = new Map(others.map((r) => [r.id, interval(r, sim)]));
  const freed = tables.map((t) => (t.p === reservation.id ? { ...plain(t), p: null } : t));
  // The places where the reservation is the own group of a fixed table.
  const fixedOwn = new Set(tables.filter((t) => t.lock && t.p === reservation.id).map(placeKey));
  // Seats chosen by hand belong to their group alone: at any other table, and
  // for any other group, the normal ones.
  const chosen = new Map(
    theirs
      .filter((t) => t.p === reservation.id && t.manual)
      .map((t) => [placeKey(t), { manual: t.manual, sides: t.sides, of: reservation.id }]),
  );
  const dress = (t) => {
    const own = chosen.get(placeKey(t));
    return own ? { ...plain(t), ...own } : plain(t);
  };
  const chairs = chairCounter(freed, env, dress);
  const there = { tables: freed, places: byPlace(freed), chairs, groups, fixedOwn, dress, p: env.p };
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
  // Sets of empty rooms built: the costliest part of a question after the checks.
  let spaces = 0;
  const built = (space) => {
    spaces++;
    return space;
  };
  // The new tables of the time asked, and then their Space, emptied.
  let added = null;
  let space = null;
  // The minutes at which reshapeFor may join tables: those where one becomes ready.
  const held = kept.map((t) => groups.get(t.p)).filter(Boolean);
  const first = Math.min(...held.map((time) => time.from));
  const readyAt = [...new Set([...held.map((time) => time.ready), ...(open ? [now] : [])])].filter(
    (at) => (at >= first || open) && !(at < now),
  );
  // Of the changes of the tables, reshapeFor sees those while the group is seated.
  const changes = [...new Set(kept.flatMap((t) => [t.s, t.e]))].filter(Number.isFinite);
  const ctx = { env, sim, limits, counter };
  // The calls that found nothing: how many of those minutes, and which changes.
  const failed = new Set();

  const firstPassing = (lists, all, fresh) => {
    for (const list of lists) if (accepts(list, all, fresh)) return list;
    return null;
  };
  /** The lists, their new tables on `base` marked with the minute when service asks for them. */
  function* fromShed(lists, base) {
    for (const list of lists) {
      if (serving) for (const t of list.slice(base.length)) t.brought = now;
      yield list;
    }
  }
  // During service storage gives a group that is not divided one table.
  function* allowed(lists) {
    for (const list of lists) if (!serving || list.length === kept.length + 1) yield list;
  }
  /** New tables with the aisles free; keeps their maker for what follows. */
  function onNew(group, all) {
    added = built(newTables(kept, group, env, limits.stock));
    const found = firstPassing(allowed(fromShed(added.clear(), kept)), all, true);
    // A side passage wider than the gap leaves places nobody can reach: once
    // more with that much between all the tables.
    const wide = accessWidth(env.p);
    if (found || wide <= seatGap(env.p)) return found;
    const apart = built(newTables(kept, group, env, limits.stock, wide));
    return firstPassing(allowed(fromShed(apart.clear(), kept)), all, true);
  }

  /** A table of the room for one part of a divided group, taken or joined; or null. */
  function inRoom(part, tables) {
    const own = new Map([...groups, [reservation.id, interval(byId.get(reservation.id), sim)]]);
    const at = { ...there, tables, groups: own, places: byPlace(tables), chairs: chairCounter(tables, env, dress) };
    const [free] = reused(at, part);
    return free ?? reshapeFor(part, tables, { ...ctx, space: (space ??= built(new Space(env, LEAN))) });
  }

  /**
   * During service, a group that asked to be divided: as many tables as asked,
   * in joined rooms, those of the room first and the others from storage.
   */
  function divided(group, all, waiting) {
    const parts = split(group.p, group.tv);
    const rooms = group.room < 0 ? [...new Map(ROOMS.map((_, r) => [roomGroup(r, env.p), r])).values()] : [group.room];
    // For each of them, the lists with no part seated, with one, with two and so on.
    const ways = rooms.map((room) => {
      const steps = [kept];
      for (const p of parts) {
        // A part of a group late takes what serves it from its time, or else from now.
        const part = (seat) => inRoom({ ...seat, p, tv: 1, room }, steps.at(-1));
        const next = part(group) ?? (waiting && part(waiting));
        if (!next) break;
        steps.push(next);
      }
      return { room, steps };
    });
    for (let k = group.tv; k >= 0; k--) {
      const rest = parts.slice(k);
      // With nothing of the room, one search over all the rooms is enough.
      for (const { room, steps } of k ? ways : [{ room: group.room, steps: [kept] }]) {
        const base = steps[k];
        if (!base) continue;
        if (!rest.length) {
          if (accepts(base, all)) return base;
          continue;
        }
        const others = { ...group, p: rest.reduce((sum, p) => sum + p, 0), tv: rest.length, room };
        const found = fromStorage(base, others, all);
        if (found) return found;
      }
    }
    return null;
  }

  /** The first list that passes with exactly `tv` new tables on this one. */
  function fromStorage(base, group, all) {
    const wide = accessWidth(env.p);
    for (const gap of wide > seatGap(env.p) ? [undefined, wide] : [undefined]) {
      const made = built(newTables(base, group, env, limits.stock, gap));
      for (const list of fromShed(made.clear(), base))
        if (list.length === base.length + group.tv && accepts(list, all, true)) return list;
      if (gap === undefined && group.tv === 1) {
        const found = firstPassing(fromShed(made.squeezed(), base), all, true);
        if (found) return found;
      }
    }
    return null;
  }

  /** A free table of the room for the group, one that fits or else free ones joined; or null. */
  function joinedOrFree(group, all) {
    const found = firstPassing(reused(there, group), all);
    if (found || group.tv > 1) return found;
    space ??= added ? added.emptied() : built(new Space(env, LEAN));
    const list = reshapeFor(group, kept, { ...ctx, space });
    return list && firstPassing([list], all);
  }

  /** The first list of the ways that passes the checks, for the group as booked in r. */
  function attempt(r, group, anew) {
    byId.set(r.id, r);
    const all = [...others, r];
    // A group late and not marked arrived sits down now, not at its time.
    const late = serving && r.arr == null && r.left == null && group.from < now;
    const sits = late ? { ...group, from: Math.min(now, group.to) } : null;
    let found = firstPassing(onOwn(there, mine, group), all);
    if (sits) found ??= firstPassing(onOwn(there, mine, sits), all);
    if (seated) return found;
    // For another table of the room it stays its whole time from now, so that
    // "Arrivato" pressed after changes nothing.
    const stay = now - group.from;
    const waiting = late && now < group.to ? { ...sits, to: group.to + stay, ready: group.ready + stay } : null;
    found ??= firstPassing(reused(there, group), all);
    if (!found && anew && !serving) found = onNew(group, all);
    const minutes = readyAt.filter((at) => at <= group.from).length;
    const call = [minutes, ...changes.filter((at) => at >= group.from && at < group.ready)].join();
    // Equal in both, the call is the same: what found nothing finds nothing again.
    if (!found && minutes && !failed.has(call)) {
      // Empty between two calls: the same one serves every time tried.
      space ??= added ? added.emptied() : built(new Space(env, LEAN));
      const list = reshapeFor(group, kept, { ...ctx, space });
      if (list) found = firstPassing([list], all);
      else failed.add(call);
    }
    if (waiting) found ??= joinedOrFree(waiting, all);
    if (serving && group.tv > 1) return found ?? (anew ? divided(group, all, waiting) : null);
    if (!found && anew && serving) found = onNew(group, all);
    if (!found && anew) found = firstPassing(fromShed(built(added).squeezed(), kept), all, true);
    return found;
  }

  /** A table against the wall: a new one, or free ones slid there; during service these first. */
  function onWall() {
    if (seated) return null;
    byId.set(reservation.id, reservation);
    const all = [...others, reservation];
    const carried = () => {
      spaces++;
      return firstPassing(fromShed(wallTables(asked, kept, env, limits.stock), kept), all, true);
    };
    const slid = () => {
      const list = reshapeFor(asked, kept, { ...ctx, space: space ?? built(new Space(env, LEAN)), wall: true });
      return list && accepts(list, all) ? list : null;
    };
    return serving ? (slid() ?? carried()) : (carried() ?? slid());
  }

  const work = () =>
    counter.n + CHECK_WORK * accepts.checked() + ANALYZE_WORK * accepts.analysed() + SPACE_WORK * spaces;
  /** The list on the places the reservation had. */
  function onItsOwn() {
    byId.set(reservation.id, reservation);
    const all = [...others, reservation];
    return [...onOwn(there, mine, asked)].find((list) => accepts(list, all)) ?? null;
  }
  return { asked, sim, now, seated, others, accepts, attempt, onWall, onItsOwn, work };
}

/** fit on records without moves marked as done to read (done.js), the other times apart. */
function fitted(tables, reservation, input, how) {
  const { now = null } = input;
  // Who never came and whose time is over gets no place.
  const over = now != null && presence(reservation, { ...input.sim, now }, now) === 'gone';
  if (over && !tables.some((t) => t.p === reservation.id)) return { tables: null, times: [], work: 0, checks: 0 };
  const question = prepare(tables, reservation, input, how);
  if (!question) return { tables: null, times: [], work: 0 };
  const { asked, accepts, attempt, onWall, onItsOwn, work } = question;
  const { ways = 'all' } = how;
  const answer = (found, wall = false) => ({
    tables: found,
    times: [],
    ...(wall && { wall }),
    work: work(),
    checks: accepts.checked(),
  });
  if (ways === 'own') return answer(onItsOwn());
  if (ways !== 'wall') {
    const found = attempt(reservation, asked, true);
    if (found) return answer(found);
  }
  if (ways !== 'plain') {
    const found = onWall();
    if (found) return answer(found, true);
  }
  return answer(null);
}
