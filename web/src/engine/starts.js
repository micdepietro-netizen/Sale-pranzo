// When the search leaves someone out: other first plans, each seating the groups
// one at a time in an order of its own and improved by rounds that take away
// more chains. The search alone always starts from the same plan.
import { lexLess } from '../layout/specs.js';
import { proven } from './prove.js';
import { EMPTY_ROUNDS, MUST, Search } from './search.js';

/** The most work of all the other starts together. */
export const STARTS_WORK = 4000000;
/** Work without a better arrangement after which a start is given up. */
const START_IDLE = 300000;
/** The usual evening makes 6 to 12 of them in the limit of work. */
const MOST_STARTS = 20;
/** Chains a round of a start takes away, at most. */
const START_REMOVED = 8;

/** Larger for a group with fewer places to go: a requested room, heads or shape. */
const hardness = (g) =>
  g.p + (g.room >= 0 ? 12 : 0) + (g.cap === 'si' || g.cap === 'no' ? 6 : 0) + (g.sh !== 'A' && g.sh !== 'I' ? 8 : 0);

/** The orders tried in turn: at random, hardest first, largest first; the last two only roughly. */
const WEIGHTS = [null, hardness, (g) => g.p];

/** The groups in the order of start number n; those that must keep a table come first. */
function ordered(groups, n, rnd) {
  const weigh = WEIGHTS[n % WEIGHTS.length];
  const list = [...groups];
  if (weigh) {
    const key = new Map(list.map((g) => [g, weigh(g) * (0.6 + 0.8 * rnd())]));
    list.sort((a, b) => key.get(b) - key.get(a));
  } else {
    for (let k = list.length - 1; k > 0; k--) {
      const j = Math.floor(rnd() * (k + 1));
      [list[k], list[j]] = [list[j], list[k]];
    }
  }
  return list.sort((a, b) => (b.w > MUST) - (a.w > MUST));
}

/**
 * Tries one start after another, until done() or `limit` work. The same input
 * gives the same starts.
 * @param {object} input as for planEvening, not changed while this runs
 * @param {number} from work done so far: the starts count on from there
 * @param {number} limit work of all the starts together; the first plan of a
 *   start is finished even beyond it
 * @param {()=>boolean} done whether the best plan seats everyone
 * @param {(plan:object,score:number[])=>Generator} offer takes each plan that may be the best
 * @returns {Generator<object|null,number>} the work done in all, `from` included
 */
export function* otherStarts(input, from, limit, done, offer) {
  let work = from;
  // A limit under the patience of one start buys none. With few free tables a start
  // is nearly all preparation, which is not counted as work: hence a number too.
  for (let n = 0; n < MOST_STARTS && limit >= START_IDLE && work < from + limit && !done(); n++) {
    const search = new Search({ ...input, seed: input.seed + 1 + n, work: limit });
    search.removed = START_REMOVED;
    const { places } = search;
    places.counter.n = places.breathed = work;
    places.budget = from + limit;
    let base = null;
    function* keep() {
      if (base && !lexLess(search.score(), base.score)) return;
      const found = yield* proven(search, base);
      if (!found) return;
      base = found;
      const [people, divided, empty] = found.score;
      yield* offer(found.plan, [people, found.plan.moves.length, divided, empty]);
    }
    yield* search.startIn(ordered(search.groups, n, search.rnd));
    yield* keep();
    let better = places.work;
    let empty = 0;
    for (let i = 1; !places.spent && !done() && empty < EMPTY_ROUNDS; i++) {
      if (places.work - better >= START_IDLE) break;
      const was = base;
      empty = (yield* search.round(i)) ? 0 : empty + 1;
      yield* places.breathe();
      yield* keep();
      if (base !== was) better = places.work;
    }
    work = places.work;
  }
  return work;
}
