// A table used by several groups is several records on one place.
import { modulesOverlap } from '../tables/geom.js';
import { modulesOf } from '../tables/shape.js';

const corners = (t) =>
  String(
    modulesOf(t)
      .map(([x, y]) => `${x} ${y}`)
      .sort(),
  );

const from = (t) => t.s ?? -Infinity;
const to = (t) => t.e ?? Infinity;

/**
 * The records of `tables` that are the same table as `t`: on the same modules,
 * at other times, with no other table on that floor between one and the next.
 * @returns {object[]} in the order of `tables`, `t` among them
 */
export function standOf(tables, t) {
  const place = corners(t);
  const floor = modulesOf(t);
  // Never two that stand at the same time: those are two tables, one on the other.
  const apart = (u) => u === t || to(u) <= from(t) || to(t) <= from(u);
  const same = tables.filter((u) => corners(u) === place && apart(u)).sort((a, b) => from(a) - from(b));
  const others = tables.filter((u) => corners(u) !== place && modulesOverlap(floor, modulesOf(u)));
  const stands = [];
  let until = -Infinity;
  for (const u of same) {
    const between = others.some((o) => from(o) < from(u) && to(o) > until);
    if (!stands.length || (from(u) > until && between)) stands.push([]);
    stands.at(-1).push(u);
    until = Math.max(until, to(u));
  }
  const mine = stands.find((list) => list.includes(t)) ?? [t];
  return tables.filter((u) => mine.includes(u));
}
