// Joining and splitting during service: free tables near each other slide and
// are put together, or apart, for a group that found no table. The number of
// 80 x 80 modules standing never changes. It is called inside the search, so
// the places tried are few and those checked in full have a cap.
import { analyze } from '../checks/analyze.js';
import { rdist } from '../core/geometry.js';
import { flood, movesBetween, obstacles, pair } from '../evening/moves.js';
import { interval, standsAt } from '../evening/timeline.js';
import { ROOMS } from '../plan/rooms.js';
import { fillOrder, roomGroup, seatGap } from '../plan/rules.js';
import { footprintGap, geometry } from '../tables/geom.js';
import { chairZones, modulesOf, rectOf } from '../tables/shape.js';
import {
  COST,
  anchored,
  byPlace,
  cornersOf,
  joined,
  keyOf,
  preference,
  screen,
  slides,
  sourcesFor,
  split,
  turnsBySize,
} from './places.js';

/** Places checked in full at one minute before it is given up. */
const TRIES = 8;

const placeOf = (u) => keyOf([u.x, u.y]);

/** A module left over from `source`: a free table where it was. */
const leftOver = ([x, y], source, t) => ({
  x,
  y,
  sh: 'I',
  k: 1,
  a: 0,
  rot: (source.rot || 0) % 2,
  mir: 0,
  h: [...source.h],
  in: 1,
  p: null,
  s: t,
});

/** What a minute offers: the free modules and, built only if a place gets that far, who is seated. */
function momentOf(t, state) {
  const { tables, timeOf, env, counter } = state;
  const usable = tables.filter(
    (u) => standsAt(u, t) && u.e === undefined && !u.lock && (u.p == null || timeOf(u.p)?.ready <= t),
  );
  const free = usable.flatMap((table) => cornersOf(table).map((at) => ({ at, table })));
  free.sort((a, b) => byPlace(a.at, b.at));
  const byKey = new Map(free.map((m, i) => [keyOf(m.at), i]));
  let seats;
  const seated = () => {
    if (!seats) {
      counter.n += COST.seated;
      const before = tables.filter((u) => (u.s ?? -Infinity) < t && (u.e ?? Infinity) >= t);
      const fp = geometry(before, env).flatMap((g, i) => {
        const at = timeOf(before[i].p);
        return at && at.from <= t && t < at.ready ? g.fp : [];
      });
      seats = { before, fp, blocked: obstacles(fp, env.floor), floods: new Map() };
    }
    return seats;
  };
  const reaches = (at) => {
    const { blocked, floods } = seated();
    const key = keyOf(at);
    if (!floods.has(key)) {
      counter.n += COST.reach;
      floods.set(key, flood(blocked, at));
    }
    return floods.get(key);
  };
  return { t, usable: new Set(usable), free, byKey, blocks: joined(free, byKey), seated, reaches, bad: new Set() };
}

/** A module or a chair of one comes closer to the table than tables may stand. */
function tooNear(table, others, { chair }, gap) {
  const outline = (t) => [...modulesOf(t), ...chairZones(t, chair)];
  const own = outline(table);
  const box = rectOf(table);
  return others.some((u) => rdist(box, rectOf(u)) < gap + 2 * chair && footprintGap(own, outline(u)) < gap - 0.01);
}

/** Whether the modules left over raise a warning where they stay, or leave the table short of seats. */
function faulty(table, rest, around, { env, counter }) {
  const margin = seatGap(env.p) + 2 * env.p.chair;
  const changed = [table, ...rest].map(rectOf);
  const near = around.filter((u) => changed.some((r) => rdist(r, rectOf(u)) <= margin));
  counter.n += COST.check;
  const { V } = analyze([...near, ...rest, table], env, true);
  return V.slice(near.length).some((v) => v.length);
}

/**
 * The records with the table at this place, or null when the modules cannot
 * slide there or what they leave is in the way. `spend` takes one of the tries.
 */
function settle(place, turns, moment, state, spend) {
  const { tables, group, env, limits, counter } = state;
  const { t, free, byKey } = moment;
  const turn = turns[place.turn];
  const { used, rest } = split(place, turn, byKey);
  const options = sourcesFor(rest, used, free, rest.length ? moment.reaches : null);
  const taken = options && pair(options.map((o) => o.map(([, i]) => i)));
  if (!taken || taken.size < rest.length) return null;

  const sources = [...used, ...taken.keys()];
  const involved = new Set(sources.map((i) => free[i].table));
  const gone = new Set(sources);
  const left = free.filter((m, i) => involved.has(m.table) && !gone.has(i)).map((m) => leftOver(m.at, m.table, t));
  const table = { ...turn.probe, x: place.x, y: place.y, h: [...turn.probe.h], p: group.id, s: t };
  // Everything that stands at some time from t to the end of the evening.
  const around = tables.filter((u) => !involved.has(u) && (u.e ?? Infinity) > t);
  const nearby = [...left, ...around.filter((u) => moment.usable.has(u))];
  if (tooNear(table, nearby, env.p, seatGap(env.p))) return null;
  // The table keeps its distance, so the same modules left over fail the same way again.
  const remains = left.map(placeOf).join(' ');
  if (moment.bad.has(remains) || !spend()) return null;
  if (left.length && faulty(table, left, around, state)) {
    moment.bad.add(remains);
    return null;
  }
  const kept = tables.flatMap((u) => (!involved.has(u) ? [u] : u.s === t ? [] : [{ ...u, e: t }]));
  const out = [...kept, table, ...left];
  // The whole minute, as the judge of the evening sees it.
  const { before, fp } = moment.seated();
  counter.n += COST.moves;
  const { blocked } = movesBetween(
    before,
    out.filter((u) => standsAt(u, t)),
    fp,
    env,
  );
  return blocked || rest.length > (limits.maxMoves ?? rest.length) ? null : out;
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
    if (n <= (limits.maxMoves ?? n)) kinds.push(['out', () => slides(turns, moment.free, moment.blocks, env)]);
    for (const [kind, list] of kinds) {
      const key = `${kind} ${n}`;
      const left = (seen.get(key) ?? list()).map((place) => screen(place, turns, moment, state)).filter(Boolean);
      seen.set(key, left);
      for (const place of [...left].sort(preference)) {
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
 * @param {{env:object,sim:{open:string,reset:number|string},limits:{maxMoves:number|null},
 *   space:import('./space.js').Space,counter:{n:number},maxPerTable:number}} ctx space
 *   is empty and is left empty; env.resById gives the groups on the tables;
 *   maxPerTable is the largest group that one table takes
 * @returns {object[]|null} the new records, those not involved being the same objects
 */
export function reshapeFor(group, tables, ctx) {
  const { env, sim, limits, space, counter, maxPerTable } = ctx;
  // One table only: a group divided over several is not reshaped.
  if (group.tv > 1 || !(group.p <= maxPerTable)) return null;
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
  const minutes = [...new Set(known.map((at) => at.ready))]
    .filter((t) => first <= t && t <= group.from)
    .sort((a, b) => b - a);
  if (!minutes.length) return null;

  const sizes = turnsBySize(group, env);
  const rooms = fillOrder(env.order, ROOMS).filter(
    (r) => group.room < 0 || roomGroup(r, env.p) === roomGroup(group.room, env.p),
  );
  const state = { tables, group, env, limits, space, counter, rooms, timeOf };
  // Going back in time free modules only get fewer and obstacles more, so each
  // minute screens what passed at the later one.
  const seen = new Map();
  const held = new Set();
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
      if (seen.size && [...seen.values()].every((list) => !list.length)) break;
    }
    return null;
  } finally {
    held.forEach((u) => space.remove(u));
  }
}
