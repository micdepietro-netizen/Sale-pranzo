// What the functions of the screens share about one evening, worked out once
// and only when asked for.
import { inter } from '../core/geometry.js';
import { modulesOverlap } from '../tables/geom.js';
import { modulesOf, rectOf } from '../tables/shape.js';
import { tableNames } from './names.js';
import { pairedMoves, setUps, unique } from './setups.js';
import { standsAt } from './timeline.js';

const corners = (t) =>
  String(
    modulesOf(t)
      .map(([x, y]) => `${x} ${y}`)
      .sort(),
  );

/**
 * The changes of minute `at` in units that happen or wait together: each set-up
 * that moves modules, then every record that hands its place to another.
 */
function unitsOf(tables, at) {
  const ended = tables.filter((t) => t.e === at && standsAt(t, at - 1));
  const started = tables.filter((t) => t.s === at && standsAt(t, at));
  const moves = pairedMoves(ended, started);
  const sets = setUps(at, moves, tables).map(({ olds, news }) => ({ olds, news, changes: true }));
  const taken = new Set(sets.flatMap((u) => [...u.olds, ...u.news]));
  const news = started.filter((t) => !taken.has(t));
  const same = ended
    .filter((t) => !taken.has(t))
    .map((old) => {
      const i = news.findIndex((t) => corners(t) === corners(old));
      return { olds: [old], news: i < 0 ? [] : news.splice(i, 1), changes: false };
    });
  const rest = news.map((t) => ({ olds: [], news: [t], changes: false }));
  return { moves: moves.map((m) => ({ at, ...m })), units: [...sets, ...same, ...rest] };
}

/**
 * Build it once for the evening and pass it to the functions of the screens;
 * build it again after any change to the tables or the reservations.
 * @param {object[]} tables table records, with optional s and e
 * @param {object[]} reservations
 * @param {object} env as for analyze
 * @param {{open:string,reset:number|string}} sim
 * @param {string[]} [given] the names of tableNames, when already at hand
 */
export function eveningOf(tables, reservations, env, sim, given) {
  const byId = new Map(reservations.map((r) => [r.id, r]));
  const own = new Map();
  for (const t of tables) {
    if (!byId.has(t.p)) continue;
    if (!own.has(t.p)) own.set(t.p, []);
    own.get(t.p).push(t);
  }
  const near = new Map();
  const shapes = new Map();
  // The rectangle around a table rules most of the others out at once.
  const shapeOf = (t) => {
    if (!shapes.has(t)) shapes.set(t, { rect: rectOf(t), modules: modulesOf(t) });
    return shapes.get(t);
  };
  const shares = (a, b) => inter(a.rect, b.rect) > 0 && modulesOverlap(a.modules, b.modules);
  const changes = new Map();
  let names;
  const cuts = unique(tables.flatMap((t) => [t.s, t.e]).filter(Number.isFinite)).sort((a, b) => a - b);
  const changesAt = (at) => {
    if (!changes.has(at)) changes.set(at, unitsOf(tables, at));
    return changes.get(at);
  };
  return {
    tables,
    reservations,
    env,
    sim,
    byId,
    cuts,
    /** The records of a group. */
    own: (id) => own.get(id) ?? [],
    /** The records that share floor with `t`, itself included. */
    near(t) {
      if (!near.has(t)) {
        const mine = shapeOf(t);
        near.set(t, new Set(tables.filter((u) => shares(mine, shapeOf(u)))));
      }
      return near.get(t);
    },
    nameOf(t) {
      names ??= new Map((given ?? tableNames(tables, env)).map((name, i) => [tables[i], name]));
      return names.get(t);
    },
    unitsAt: (at) => changesAt(at).units,
    /** The moves of one minute, paired without looking at the way. */
    movesAt: (at) => (cuts.includes(at) ? changesAt(at).moves : []),
  };
}
