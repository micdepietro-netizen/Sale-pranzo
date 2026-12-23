// Joining and splitting during service: free tables near each other slide and
// are put together, or apart, for a group that found no table. The number of
// 80 x 80 modules standing never changes.
import { analyze } from '../checks/analyze.js';
import { flood, movesBetween, obstacles } from '../evening/moves.js';
import { interval, standsAt } from '../evening/timeline.js';
import { orientations, tableSpecs } from '../layout/specs.js';
import { ROOMS, roomAt } from '../plan/rooms.js';
import { fillOrder, roomGroup } from '../plan/rules.js';
import { geometry } from '../tables/geom.js';
import { heightOf, modulesOf, widthOf } from '../tables/shape.js';
import { single, tableRange } from './place.js';
import { byPlace, cornersOf, positions, sourceSets } from './sources.js';

/** Shapes tried for the table, the best first, as when the evening is planned. */
const SPECS = 3;

/** What stays the same for every place tried at minute `t`. */
function momentOf(tables, t, ctx) {
  const { env, sim } = ctx;
  const time = (p) => {
    const r = env.resById(p);
    return r && interval(r, sim);
  };
  const before = tables.filter((u) => (u.s ?? -Infinity) < t && (u.e ?? Infinity) >= t);
  const seated = geometry(before, env).flatMap((g, i) => {
    const at = time(before[i].p);
    return at && at.from <= t && t < at.ready ? g.fp : [];
  });
  const blocked = obstacles(seated, env.floor);
  const floods = new Map();
  return {
    t,
    before,
    seated,
    /** Where a module at `source` can slide while the seated groups are there. */
    reaches: (source) => {
      const key = String(source);
      if (!floods.has(key)) floods.set(key, flood(blocked, source));
      return floods.get(key);
    },
    now: tables.filter((u) => standsAt(u, t)),
    // Everything that stands at some time from t to the end of the evening.
    ahead: tables.filter((u) => (u.e ?? Infinity) > t),
    usable: tables.filter(
      (u) => standsAt(u, t) && u.e === undefined && !u.lock && (u.p == null || time(u.p)?.ready <= t),
    ),
  };
}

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

/**
 * The records with `table` made of the modules of `set`, or null when the
 * modules cannot slide there or the ones left over are in the way.
 */
function attempt(tables, table, set, moment, ctx) {
  const { env, space, counter } = ctx;
  const { t, before, seated, now, ahead } = moment;
  const after = [...now.filter((u) => !set.members.includes(u)), table];
  const { moves, blocked } = movesBetween(before, after, seated, env);
  const corners = cornersOf(table);
  const covered = new Set(corners.map(String));
  const moved = new Set(moves.map((m) => String(m.from)));
  const unused = set.corners.filter((c) => !covered.has(String(c)) && !moved.has(String(c)));
  // Every module of the table that was not there has slid there, and nothing else is missing.
  const there = new Set([...set.corners, ...before.flatMap(cornersOf)].map(String));
  const reached = new Set(moves.map((m) => String(m.to)));
  if (blocked !== unused.length || !corners.every((c) => there.has(String(c)) || reached.has(String(c)))) return null;

  const involved = new Set(
    set.members.filter((u) => cornersOf(u).some((c) => covered.has(String(c)) || moved.has(String(c)))),
  );
  const rest = [...involved].flatMap((u) =>
    cornersOf(u)
      .filter((c) => unused.some((d) => String(d) === String(c)))
      .map((c) => leftOver(c, u, t)),
  );
  if (rest.length) {
    rest.forEach((u) => space.add(u));
    const clear = space.fits(table, counter);
    rest.forEach((u) => space.remove(u));
    if (!clear) return null;
    const list = [...ahead.filter((u) => !involved.has(u)), ...rest, table];
    const { V } = analyze(list, env, true);
    if (V.slice(-rest.length - 1).some((v) => v.length)) return null;
  }
  rest.sort((a, b) => byPlace([a.x, a.y], [b.x, b.y]));
  const kept = tables.flatMap((u) => (!involved.has(u) ? [u] : u.s === t ? [] : [{ ...u, e: t }]));
  return [...kept, table, ...rest];
}

/**
 * The first table that works at this minute: the fewest modules in it, then the
 * fewest modules moved, then the nearest sources, then the place.
 */
function atMoment(tables, group, specs, rooms, moment, ctx) {
  const { env, limits, space, counter } = ctx;
  const sets = sourceSets(moment.usable, specs);
  for (const n of new Set(specs.map((s) => s.n))) {
    const most = Math.min(limits.maxMoves ?? n, n);
    for (let moving = 0; moving <= most; moving++) {
      for (const set of sets) {
        const { spec, n: size } = specs[set.rank];
        if (size !== n) continue;
        // The sources leave the space only when a place gets as far as being tested.
        let lifted = false;
        const lift = () => {
          if (!lifted) set.members.forEach((u) => space.remove(u));
          lifted = true;
        };
        try {
          for (const [rot, mir] of orientations(spec)) {
            const turned = { ...spec, x: 0, y: 0, rot, mir };
            const tableAt = (x, y) => ({ ...turned, x, y, h: [...spec.h], p: group.id, s: moment.t });
            // One object is moved around: most places are refused.
            const probe = tableAt(0, 0);
            const [w, h] = [widthOf(probe), heightOf(probe)];
            const fits = (x, y) => {
              if (!rooms.includes(roomAt(x + w / 2, y + h / 2, env.p.merge))) return false;
              lift();
              probe.x = x;
              probe.y = y;
              return space.fits(probe, counter);
            };
            const corners = cornersOf(turned);
            for (const [x, y] of positions(corners, set.corners, n - moving, rooms, moment.reaches, fits)) {
              const table = tableAt(x, y);
              const out = attempt(tables, table, set, moment, ctx);
              if (out) return out;
            }
          }
        } finally {
          if (lifted) set.members.forEach((u) => space.add(u));
        }
      }
    }
  }
  return null;
}

/**
 * Seats a group that has no table by sliding free tables standing near each
 * other, at the latest minute a table became ready before it arrives.
 * @param {import('./chains.js').Group} group
 * @param {object[]} tables the records of the evening; they are not changed
 * @param {{env:object,sim:{open:string,reset:number|string},limits:{maxMoves:number|null},
 *   space:import('./space.js').Space,counter:{n:number}}} ctx space is empty and is
 *   left empty; env.resById gives the groups on the tables
 * @returns {object[]|null} the new records, those not involved being the same objects
 */
export function reshapeFor(group, tables, ctx) {
  const { env, sim, space } = ctx;
  // One table only: a group divided over several is not reshaped.
  if (group.tv > 1 || tableRange(single(group)).least > 1) return null;
  const specs = tableSpecs({ p: group.p, sh: group.sh, cap: group.cap }, env.p)
    .slice(0, SPECS)
    .map((spec) => ({ spec, n: modulesOf({ ...spec, x: 0, y: 0 }).length }));
  const fewest = Math.min(...specs.map((s) => s.n));
  const rooms = fillOrder(env.order, ROOMS).filter(
    (r) => group.room < 0 || roomGroup(r, env.p) === roomGroup(group.room, env.p),
  );

  const times = tables.flatMap((u) => {
    const r = env.resById(u.p);
    return (r && interval(r, sim)) || [];
  });
  const first = Math.min(...times.map((at) => at.from));
  const minutes = [...new Set(times.map((at) => at.ready))]
    .filter((t) => first <= t && t <= group.from)
    .sort((a, b) => b - a);

  for (const t of minutes) {
    const moment = momentOf(tables, t, ctx);
    if (moment.usable.reduce((s, u) => s + modulesOf(u).length, 0) < fewest) continue;
    moment.ahead.forEach((u) => space.add(u));
    try {
      const out = atMoment(tables, group, specs, rooms, moment, ctx);
      if (out) return out;
    } finally {
      moment.ahead.forEach((u) => space.remove(u));
    }
  }
  return null;
}
