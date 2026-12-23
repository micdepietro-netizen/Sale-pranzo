// Seats the groups a plan leaves out by joining and splitting free tables during
// service. The changes belong to that plan only: the search does not see them.
import { clone } from '../core/clone.js';
import { moments } from '../evening/timeline.js';
import { lexLess } from '../layout/specs.js';
import { byArrival } from './chains.js';
import { LEAN } from './place.js';
import { CHECK_COST } from './prove.js';
import { reshapeFor } from './reshape.js';
import { Space } from './space.js';
import { seatsOf } from './unit.js';

/**
 * For the arrangement of the units as they are, when it leaves someone out and is
 * not worse than the best one of the search: the plan with more groups seated,
 * scored as [-people, moves, divided, empty seats]. The same tables are tried
 * only once.
 * @param {object} search the Search of plan.js
 * @returns {(base:{score:number[]})=>Generator<null,{plan:object,score:number[]}|null>}
 *   base is the best arrangement of the search; null when nothing can be added
 */
export function joinedFor(search) {
  const { places, judge, env, sim, limits } = search;
  // Built on first use, and empty between two calls.
  let space = null;
  const tried = new Set();
  return function* (base) {
    if (places.spent || lexLess(base.score, search.score()) || !search.missing().length) return null;
    const plan = search.plan();
    // The same tables give the same answer.
    const key = plan.tables
      .map((t) => JSON.stringify(t))
      .sort()
      .join();
    if (tried.has(key)) return null;
    tried.add(key);
    const [, divided, empty] = search.score();
    const seated = [];
    let { tables } = plan;
    let moves = [];
    let extra = 0;
    for (const group of search.missing().sort(byArrival)) {
      if (places.spent) break;
      space ??= new Space(env, LEAN);
      const out = reshapeFor(group, tables, { env, sim, limits, space, counter: places.counter });
      yield* places.breathe();
      if (!out) continue;
      // The full check analyses the room once for each layout of the evening.
      places.charge(CHECK_COST * moments(out).length);
      const verdict = judge.verdict(out);
      yield* places.breathe();
      if (!verdict.ok) continue;
      tables = out;
      ({ moves } = verdict);
      seated.push(group);
      const [table] = out.filter((t) => t.p === group.id);
      extra += seatsOf([table], env.p)[0] - group.p;
    }
    if (!seated.length) return null;
    const ids = new Set(seated.map((g) => g.id));
    const people = plan.people + seated.reduce((s, g) => s + g.p, 0);
    const missing = plan.missing.filter((m) => !ids.has(m.id));
    return {
      // Copies: the records not involved are those of the plan it starts from.
      plan: { tables: clone(tables), missing, people, moves, work: places.work },
      score: [-(people - search.seatedByHand), moves.length, divided, empty + extra],
    };
  };
}
