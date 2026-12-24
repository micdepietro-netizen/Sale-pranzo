// What a list of tables is worth for a whole evening, and whether it says
// anything that the evening did not say before.
import { checkEvening } from '../evening/check.js';
import { presence } from '../evening/now.js';
import { lexLess } from '../layout/specs.js';
import { placeKey } from '../tables/shape.js';
import { groupOf } from './chains.js';
import { newWarnings, textsOf } from './judge.js';
import { scoreOf, single } from './unit.js';

/**
 * The evening as the engine reads it: copies of the reservations, the present
 * minute in sim, and `plan(tables)` for a list of its records.
 */
export function eveningOf(input) {
  const { now = null, limits } = input;
  const sim = now == null ? { ...input.sim } : { ...input.sim, now };
  const reservations = input.reservations.map((r) => ({ ...r }));
  const byId = new Map(reservations.map((r) => [r.id, r]));
  const env = { ...input.env, resById: (id) => byId.get(id) };
  const layouts = new Map();
  const check = (list) => checkEvening(list, reservations, env, sim, limits, layouts);
  const before = check(input.tables);
  const places = new Map();
  input.tables.forEach((t, i) => {
    places.set(placeKey(t), new Set([...(places.get(placeKey(t)) ?? []), ...textsOf(before.byTable[i])]));
  });
  const gone = (r) => now != null && presence(r, sim, now) === 'gone';

  /** The plan of a list, as planEvening reports one, and whether it adds no warning. */
  function plan(tables, work = 0) {
    const found = check(tables);
    const added = newWarnings(found, before, (i) => places.get(placeKey(tables[i])));
    const seated = new Set(tables.map((t) => t.p));
    const missing = reservations
      .filter((r) => !seated.has(r.id) && !gone(r))
      .map((r) => ({ id: r.id, why: !(+r.p > 0) ? 'people' : !groupOf(r, sim) ? 'time' : 'room' }));
    const people = reservations.reduce((s, r) => s + (seated.has(r.id) && !gone(r) && +r.p > 0 ? +r.p : 0), 0);
    return {
      plan: { tables, missing, people, moves: found.moves, work },
      clean: !added.records.length && !added.general,
    };
  }

  /** [-people, moves, divided groups, empty seats] of a plan: smaller is better. */
  function score({ tables, people, moves }) {
    const units = reservations.flatMap((r) => {
      const group = groupOf(r, sim);
      const own = [...new Map(tables.filter((t) => t.p === r.id).map((t) => [placeKey(t), t])).values()];
      return group && own.length && !gone(r) ? [{ chain: single(group), tables: own }] : [];
    });
    const [, divided, empty] = scoreOf(units, env.p);
    return [-people, moves.length, divided, empty];
  }

  return {
    sim,
    env,
    layouts,
    reservations,
    byId,
    plan,
    score,
    gone,
    better: (a, b) => lexLess(score(a), score(b)),
  };
}

/** The groups without a table that can be planned, by arrival. */
export function outside({ reservations, sim, gone }, tables) {
  const seated = new Set(tables.map((t) => t.p));
  return reservations
    .filter((r) => !seated.has(r.id) && !gone(r))
    .flatMap((r) => (groupOf(r, sim) ? [{ r, group: groupOf(r, sim) }] : []))
    .sort((a, b) => a.group.from - b.group.from || a.group.id - b.group.id);
}
