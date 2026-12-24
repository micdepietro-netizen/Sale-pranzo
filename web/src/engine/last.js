// The last way for the groups a plan leaves out: a table against the wall.
import { clone } from '../core/clone.js';
import { placeKey } from '../tables/shape.js';
import { groupOf } from './chains.js';
import { fit } from './insert.js';

/** Groups left out for which the wall is tried: the first ones by size. */
export const WALL_GROUPS = 8;

/**
 * The plan with those it left out for lack of room on tables against the wall,
 * the largest first; a later group may use the same table after an earlier one.
 * At most WALL_GROUPS are tried, each as fit() does with the wall alone. The
 * work of this pass is not counted in plan.work, which tells of the search.
 * @returns {Generator<null,object>} the same plan when nobody gains
 */
export function* againstWall(input, plan) {
  const byId = new Map(input.reservations.map((r) => [r.id, r]));
  const left = plan.missing
    .filter((m) => m.why === 'room')
    .map((m) => ({ r: byId.get(m.id), group: groupOf(byId.get(m.id), input.sim) }))
    .filter(({ group }) => group && group.tv === 1)
    .sort((a, b) => b.group.p - a.group.p || a.group.from - b.group.from || a.r.id - b.r.id)
    .slice(0, WALL_GROUPS);
  let { tables } = plan;
  const wall = [];
  const made = new Set();
  let people = 0;
  const layouts = new Map();
  for (const { r, group } of left) {
    // First a table the wall has already given, then a new one.
    let got = null;
    for (const place of made) {
      got = fit(tables, r, { ...input, tables }, { own: [place], times: false, ways: 'own', layouts });
      if (got.tables) break;
    }
    if (!got?.tables) got = fit(tables, r, { ...input, tables }, { own: [], times: false, ways: 'wall', layouts });
    yield null;
    if (!got.tables) continue;
    tables = got.tables;
    tables.filter((t) => t.p === r.id).forEach((t) => made.add(placeKey(t)));
    wall.push(r.id);
    people += group.p;
  }
  if (!wall.length) return plan;
  return {
    ...plan,
    tables: clone(tables),
    missing: plan.missing.filter((m) => !wall.includes(m.id)),
    people: plan.people + people,
    wall,
  };
}
