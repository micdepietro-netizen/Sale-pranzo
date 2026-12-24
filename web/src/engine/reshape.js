// Joining and splitting during service: free tables near each other slide and
// are put together, or apart, for a group that found no table. The number of
// 80 x 80 modules standing never changes. The build by arrival and one more
// reservation call it many times, so the places tried are few and those checked
// in full have a cap.
import { flood, obstacles, seatedAt } from '../evening/moves.js';
import { opening } from '../evening/now.js';
import { interval, standsAt } from '../evening/timeline.js';
import { ROOMS } from '../plan/rooms.js';
import { MAX_PER_TABLE, fillOrder, roomGroup } from '../plan/rules.js';
import { placeKey } from '../tables/shape.js';
import {
  COST,
  SLIDE_PLACES,
  anchored,
  byRow,
  cornerKey,
  cornersOf,
  joined,
  preference,
  screen,
  slides,
  turnsBySize,
} from './places.js';
import { settle } from './settle.js';
import { wallCheck, wallTurns } from './wall.js';

/** Places checked in full at one minute before it is given up. */
const TRIES = 8;

/**
 * Places checked against the modules that can slide in one call: those refused
 * there do not count as tries and come back at every earlier minute.
 */
const SETTLE_CALLS = 200;

/** What a minute offers: the free modules and, built only if a place gets that far, who is seated. */
function momentOf(t, state) {
  const { tables, timeOf, fixed, env, counter } = state;
  const usable = tables.filter(
    (u) => standsAt(u, t) && u.e === undefined && !fixed.has(placeKey(u)) && (u.p == null || timeOf(u.p)?.ready <= t),
  );
  const free = usable.flatMap((table) => cornersOf(table).map((at) => ({ at, table })));
  free.sort((a, b) => byRow(a.at, b.at));
  const byKey = new Map(free.map((m, i) => [cornerKey(m.at), i]));
  let seats;
  const seated = () => {
    if (!seats) {
      counter.n += COST.seated;
      const before = tables.filter((u) => (u.s ?? -Infinity) < t && (u.e ?? Infinity) >= t);
      const fp = seatedAt(before, t, timeOf, env);
      seats = { before, fp, blocked: obstacles(fp, env.floor), floods: new Map() };
    }
    return seats;
  };
  const reaches = (at) => {
    const { blocked, floods } = seated();
    const key = cornerKey(at);
    if (!floods.has(key)) {
      counter.n += COST.reach;
      floods.set(key, flood(blocked, at));
    }
    return floods.get(key);
  };
  return { t, usable: new Set(usable), free, byKey, blocks: joined(free, byKey), seated, reaches, bad: new Set() };
}

/**
 * The first place that works at this minute: the sizes with fewest modules first,
 * and for each the places with a module that stays before the slides out of a block.
 */
function atMinute(moment, sizes, seen, state) {
  const { env, limits } = state;
  let tries = TRIES;
  const spend = () => tries-- > 0;
  for (const turns of sizes) {
    const { n } = turns[0];
    if (moment.free.length < n) continue;
    const kinds = [['stay', () => anchored(turns, moment.free)]];
    // Out of a block every module of the table moves.
    if (n <= (limits.maxMoves ?? n))
      kinds.push(['out', () => slides(turns, moment.free, moment.blocks, env, state.budget, state.counter)]);
    for (const [kind, list] of kinds) {
      const key = `${kind} ${n}`;
      const left = (seen.get(key) ?? list()).map((place) => screen(place, turns, moment, state)).filter(Boolean);
      seen.set(key, left);
      for (const place of [...left].sort(preference)) {
        if (!state.budget.settles) return null;
        state.budget.settles--;
        const out = settle(place, turns, moment, state, spend);
        if (out) return out;
        if (tries < 0) return null;
      }
    }
  }
  return null;
}

/**
 * Seats a group that has no table by sliding free tables standing near each
 * other, at the latest minute a table became ready before it arrives. At least
 * one module of the new table stays where it is, except when the table is taken
 * out of a larger block of joined modules.
 * @param {import('./chains.js').Group} group
 * @param {object[]} tables the records of the evening; they are not changed
 * @param {{env:object,sim:{open:string,reset:number|string,now?:number|null},limits:{maxMoves:number|null},
 *   space:import('./space.js').Space,counter:{n:number},wall?:boolean}} ctx space is empty and is
 *   left empty; env.resById gives the groups on the tables. With sim.now no table
 *   moves at a minute already past, and from the opening on they may also move
 *   now. With wall the new table has one side against the wall (wall.js)
 * @returns {object[]|null} the new records, those not involved being the same objects
 */
export function reshapeFor(group, tables, ctx) {
  const { env, sim, limits, space, counter } = ctx;
  // One table only: a group divided over several is not reshaped.
  if (group.tv > 1 || !(group.p <= MAX_PER_TABLE)) return null;
  const times = new Map();
  const timeOf = (p) => {
    if (!times.has(p)) {
      const r = env.resById(p);
      times.set(p, r ? interval(r, sim) : null);
    }
    return times.get(p);
  };
  const known = tables.map((u) => timeOf(u.p)).filter(Boolean);
  const first = Math.min(...known.map((at) => at.from));
  const now = sim.now ?? -Infinity;
  const serving = now >= opening(sim);
  const minutes = [...new Set([...known.map((at) => at.ready), ...(serving ? [now] : [])])]
    .filter((t) => now <= t && t <= group.from && (first <= t || serving))
    .sort((a, b) => b - a);
  if (!minutes.length) return null;

  const sizes = ctx.wall ? wallTurns(group, env) : turnsBySize(group, env);
  if (!sizes.length) return null;
  const rooms = fillOrder(env.order, ROOMS).filter(
    (r) => group.room < 0 || roomGroup(r, env.p) === roomGroup(group.room, env.p),
  );
  const budget = { n: SLIDE_PLACES, settles: SETTLE_CALLS };
  // A guest on a fixed table has a record without lock at its place.
  const fixed = new Set(tables.filter((u) => u.lock).map(placeKey));
  const state = { tables, group, env, limits, space, counter, rooms, timeOf, budget, fixed };
  // Going back in time free modules only get fewer and obstacles more, so each
  // minute screens what passed at the later one.
  const seen = new Map();
  const held = new Set();
  if (ctx.wall) state.wall = wallCheck(group, env, held);
  try {
    for (const t of minutes) {
      counter.n += COST.minute;
      const moment = momentOf(t, state);
      if (moment.free.length < sizes[0][0].n) break;
      for (const u of tables) {
        if (held.has(u) || moment.usable.has(u) || (u.e ?? Infinity) <= t) continue;
        counter.n += COST.record;
        space.add(u);
        held.add(u);
      }
      const out = atMinute(moment, sizes, seen, state);
      if (out) return out;
      if (!budget.settles) break;
      if (seen.size && [...seen.values()].every((list) => !list.length)) break;
    }
    return null;
  } finally {
    held.forEach((u) => space.remove(u));
  }
}
