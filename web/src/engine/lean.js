// How far from the walls the aisles of an evening are reserved.

/** Mean people of a group to place from which the aisles may run along the walls. */
export const LARGE_MEAN = 8;

/**
 * How far the reserved aisle is kept from the walls for smaller groups, and for
 * one more reservation. One for all the aisles: each way has its own.
 */
export const LEAN = 4;

/** The same for large groups: not at all, which leaves the middle of the rooms to their tables. */
export const WALL_LEAN = 0;

/** The lean of an evening, by the mean size of the groups to place. */
export function leanFor(groups) {
  const people = groups.reduce((s, g) => s + g.p, 0);
  return groups.length && people >= LARGE_MEAN * groups.length ? WALL_LEAN : LEAN;
}
