// One name for each table record for the whole evening, so that a move can say
// which table to take where. The tables standing at the opening are named by
// position, as geometry() does; a later record takes its name from the tables
// it is made of. Cheap: it runs at every frame of a drag.
import { ROOMS } from '../plan/rooms.js';
import { roomOfTable } from '../tables/place.js';
import { modulesOf } from '../tables/shape.js';
import { changed, distance2, MAX_SLIDE, pair } from './moves.js';
import { standsAt } from './timeline.js';

const OUTSIDE = '?';

/** What the names read of a record. */
function factsOf(t, i, merge) {
  const corners = modulesOf(t).map(([x, y]) => [x, y]);
  const keys = corners.map(String);
  const room = roomOfTable(t, merge);
  return { i, t, room, corners, keys, place: [...keys].sort().join(';'), name: OUTSIDE };
}

// The order of today's names: room, then top to bottom and left to right.
const byPosition = (a, b) => a.room - b.room || a.t.y - b.t.y || a.t.x - b.t.x || a.i - b.i;
const byName = (a, b) => a.room - b.room || a.name.slice(1) - b.name.slice(1) || a.i - b.i;

/**
 * Where each module set down comes from, by its corner: the modules that change
 * place, paired as movesBetween pairs them, without looking at the way.
 * @returns {Map<string,string>} corner left by corner reached
 */
function sources(made, ended) {
  const records = (list) => list.map((f) => f.t);
  const from = changed(records(ended), records(made));
  const to = changed(records(made), records(ended));
  const options = to.map((d) =>
    [...from.keys()]
      .filter((s) => distance2(from[s], d) <= MAX_SLIDE ** 2)
      .sort((a, b) => distance2(from[a], d) - distance2(from[b], d)),
  );
  return new Map([...pair(options)].map(([s, d]) => [String(to[d]), String(from[s])]));
}

/** Gives `made` the name, when it is of its room and nobody standing holds it. */
function claim(made, name, held) {
  if (made.name !== OUTSIDE || made.room < 0 || !name?.startsWith(ROOMS[made.room].k) || held.has(name)) return false;
  made.name = name;
  held.add(name);
  return true;
}

/** Gives the name of at most one record taken apart to at most one new record, in the order of `pairs`. */
function inherit(pairs, held, used) {
  for (const [made, old] of pairs) {
    if (!used.has(old) && claim(made, old.name, held)) used.add(old);
  }
}

/** Names the records set up at one minute, after those taken apart then. */
function setUp(made, ended, held, places) {
  made.sort(byPosition);
  ended.sort(byName);
  const used = new Set();
  const pairs = made.flatMap((m) => ended.map((old) => [m, old]));
  // The same place keeps the name.
  inherit(
    pairs.filter(([m, old]) => m.place === old.place),
    held,
    used,
  );

  // Then the part that stays where it was: a whole one first, among those the
  // first in order, then the one that leaves the most modules.
  const shared = pairs
    .map(([m, old]) => {
      const n = old.keys.filter((k) => m.keys.includes(k)).length;
      return { m, old, n, part: n < Math.min(old.keys.length, m.keys.length) };
    })
    .filter((x) => x.n)
    .sort((a, b) => a.part - b.part || byName(a.old, b.old) || b.n - a.n || byPosition(a.m, b.m));
  inherit(
    shared.map((x) => [x.m, x.old]),
    held,
    used,
  );

  // Then the table most of the modules come from.
  const from = sources(made, ended);
  const carried = pairs
    .map(([m, old]) => ({ m, old, n: m.keys.filter((k) => old.keys.includes(from.get(k) ?? k)).length }))
    .filter((x) => x.n)
    .sort((a, b) => b.n - a.n || byName(a.old, b.old) || byPosition(a.m, b.m));
  inherit(
    carried.map((x) => [x.m, x.old]),
    held,
    used,
  );

  // A place that had a name before takes it back.
  for (const m of made) claim(m, places.get(m.place), held);

  for (const m of made) {
    for (let n = 1; m.room >= 0 && m.name === OUTSIDE; n++) claim(m, ROOMS[m.room].k + n, held);
  }
}

/**
 * The name of each record of `tables` for the whole evening. Names are given in
 * time order, each set-up from the one before: a change to the plan can give
 * another name to the tables that follow it. No two records that
 * stand at the same moment share one, apart from those outside every room ('?').
 * With no s and e anywhere these are the names of geometry().
 * @param {object[]} tables table records, with optional s and e
 * @param {{p:{merge:boolean}}} env as for analyze
 * @returns {string[]} by index of `tables`
 */
export function tableNames(tables, env) {
  const all = tables.map((t, i) => factsOf(t, i, env.p.merge));
  const count = ROOMS.map(() => 0);
  for (const f of all.filter((x) => x.t.s === undefined).sort(byPosition)) {
    if (f.room >= 0) f.name = ROOMS[f.room].k + ++count[f.room];
  }
  const places = new Map();
  const remember = (list) => list.forEach((f) => f.name !== OUTSIDE && places.set(f.place, f.name));
  remember(all);

  const starts = [...new Set(tables.map((t) => t.s).filter((s) => s !== undefined))].sort((a, b) => a - b);
  for (const at of starts) {
    const standing = all.filter((f) => standsAt(f.t, at));
    const held = new Set(standing.filter((f) => f.t.s !== at).map((f) => f.name));
    setUp(
      standing.filter((f) => f.t.s === at),
      all.filter((f) => f.t.e === at),
      held,
      places,
    );
    remember(standing);
  }
  return all.map((f) => f.name);
}
