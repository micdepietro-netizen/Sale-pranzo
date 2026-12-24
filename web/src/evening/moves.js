// Moves of free tables between two moments of the evening. Tables are made of
// 80 x 80 modules: each one that changes place slides there from where it was.
import { G, N, cells, prefix, sumXYWH } from '../core/grid.js';
import { geometry } from '../tables/geom.js';
import { MODULE, modulesOf } from '../tables/shape.js';

/** Longest slide of a free table, in centimetres. */
export const MAX_SLIDE = 200;

// Steps of one cell from the start to the side of the square a slide stays in.
const REACH = MAX_SLIDE / G;
const SIDE = 2 * REACH + 1;

const byPlace = (a, b) => a[0] - b[0] || a[1] - b[1];
// Squared, so that whole numbers are compared and every browser picks the same table.
export const distance2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
const near = (a, b) => distance2(a, b) <= MAX_SLIDE ** 2;

/**
 * Footprints of the groups seated at minute `at`, at the tables of `tables`.
 * timeOf(p) gives the interval of the reservation of a record, or nothing.
 */
export function seatedAt(tables, at, timeOf, env) {
  return geometry(tables, env).flatMap((g, i) => {
    const time = timeOf(tables[i].p);
    return time && time.from <= at && at < time.ready ? g.fp : [];
  });
}

/** Top left corners of the modules of `tables` that `others` does not have in the same place. */
export function changed(tables, others) {
  const corners = (list) => list.flatMap(modulesOf).map(([x, y]) => [x, y]);
  const kept = new Set(corners(others).map(String));
  return corners(tables)
    .filter((c) => !kept.has(String(c)))
    .sort(byPlace);
}

/** Cells a sliding table cannot cross, as prefix sums. */
export function obstacles(seated, floor) {
  const mask = new Uint8Array(N);
  for (let c = 0; c < N; c++) mask[c] = floor.free[c] ? 0 : 1;
  seated.forEach((r) => cells(r, (c) => (mask[c] = 1)));
  return prefix(mask);
}

/**
 * Floods the corners a module can slide to from (x0, y0), one cell at a time.
 * A corner on another alignment counts as the nearest step from the start.
 * @returns {(to:number[])=>boolean} for corners at most MAX_SLIDE away
 */
export function flood(P, [x0, y0]) {
  const seen = new Uint8Array(SIDE * SIDE);
  const todo = [];
  const visit = (i, j) => {
    if (i < 0 || j < 0 || i >= SIDE || j >= SIDE || seen[j * SIDE + i]) return;
    if (sumXYWH(P, x0 + (i - REACH) * G, y0 + (j - REACH) * G, MODULE, MODULE)) return;
    seen[j * SIDE + i] = 1;
    todo.push([i, j]);
  };
  visit(REACH, REACH);
  while (todo.length) {
    const [i, j] = todo.pop();
    visit(i - 1, j);
    visit(i + 1, j);
    visit(i, j - 1);
    visit(i, j + 1);
  }
  return ([x, y]) => seen[(Math.round((y - y0) / G) + REACH) * SIDE + Math.round((x - x0) / G) + REACH] === 1;
}

/**
 * Pairs as many destinations as possible with a source each, along augmenting paths.
 * @param {number[][]} options for each destination, the sources that reach it, preferred first
 * @returns {Map<number,number>} destination of each source used
 */
export function pair(options) {
  const taken = new Map();
  const assign = (d, tried) =>
    options[d].some((s) => {
      if (tried.has(s)) return false;
      tried.add(s);
      if (taken.has(s) && !assign(taken.get(s), tried)) return false;
      taken.set(s, d);
      return true;
    });
  options.forEach((_, d) => assign(d, new Set()));
  return taken;
}

/**
 * The slides that turn the tables standing before a change into those after it.
 * Positions lie on the 5 cm grid or on the grid of a room, whose corner need not
 * be on it, and moves keep them as they are; two records on the same place are
 * left to analyze.
 * @param {object[]} before table records just before the change
 * @param {object[]} after table records just after it
 * @param {number[][]} seated footprints [x, y, w, h] of the groups at the table then
 * @param {{floor:{free:Uint8Array}}} env
 * @returns {{moves:{from:number[],to:number[]}[],blocked:number}} moves in order
 *   of destination; blocked counts the modules that cannot be accounted for
 */
export function movesBetween(before, after, seated, env) {
  const from = changed(before, after);
  const to = changed(after, before);
  let moves = [];
  if (from.some((s) => to.some((d) => near(s, d)))) {
    const P = obstacles(seated, env.floor);
    const reaches = from.map((s) => (to.some((d) => near(s, d)) ? flood(P, s) : null));
    const options = to.map((d) =>
      [...from.keys()]
        .filter((s) => near(from[s], d) && reaches[s](d))
        .sort((a, b) => distance2(from[a], d) - distance2(from[b], d)),
    );
    moves = [...pair(options)].sort((a, b) => a[1] - b[1]).map(([s, d]) => ({ from: from[s], to: to[d] }));
  }
  // A source and a destination that cannot be paired are one failure, not two.
  return { moves, blocked: Math.max(from.length, to.length) - moves.length };
}
