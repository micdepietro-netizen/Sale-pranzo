// The plan of an evening. The groups are chained on the tables and placed
// largest first; then, until the work is used up, a few chains are taken away
// and placed again, and the result is kept when it is not worse. All tables
// stand from before opening to the end. The same input gives the same plan.
import { lexLess } from '../layout/specs.js';
import { seeded } from '../reservations/generate.js';
import { roomOfTable } from '../tables/place.js';
import { heightOf, widthOf } from '../tables/shape.js';
import { buildChains, groupOf } from './chains.js';
import { Judge, records } from './judge.js';
import { Places, seatsOf, single, tableRange } from './place.js';

/** Work done on improving the first plan before the search stops. */
export const DEFAULT_WORK = 3000000;
/** Work charged for a full analyze. */
const CHECK_COST = 20000;

/** Chains taken away at a time. */
const REMOVED = 4;

/** Rounds without a single table after which there is nothing to try. */
const EMPTY_ROUNDS = 8;

/**
 * @typedef {{tables:object[],missing:{id:number,why:'time'|'people'|'room'}[],people:number,moves:object[],work:number}} Plan
 * work is all the work done when the plan was yielded or returned.
 */

const byPeople = (a, b) => Math.ceil(b.p / b.tv) - Math.ceil(a.p / a.tv) || b.p - a.p || a.id - b.id;

/** Smaller is better: people left out, groups divided beyond need, empty seats. No table moves. */
export function scoreOf(units, chair) {
  let people = 0;
  let divided = 0;
  let empty = 0;
  for (const u of units) {
    const seats = seatsOf(u.tables, { chair }).reduce((s, n) => s + n, 0);
    for (const g of u.chain.groups) {
      people += g.p;
      empty += seats - g.p;
    }
    if (u.tables.length > tableRange(u.chain).least) divided++;
  }
  return [-people, divided, empty];
}

class Search {
  constructor(input) {
    const { tables, env, sim, limits, work, seed } = input;
    // Settings and reservations are copied: the panel changes them while the engine pauses.
    const reservations = input.reservations.map((r) => ({ ...r }));
    const byId = new Map(reservations.map((r) => [r.id, r]));
    this.env = {
      ...env,
      p: { ...env.p },
      zones: (env.zones || []).map((z) => [...z]),
      resById: (id) => byId.get(id),
    };
    this.reservations = reservations;
    this.rnd = seeded(seed);
    this.fixed = tables.filter((t) => t.lock).map((t) => structuredClone(t));
    this.places = new Places(this.env, this.fixed, limits.stock);
    this.work = Number.isFinite(work) ? work : DEFAULT_WORK;
    this.judge = new Judge(this.fixed, reservations, this.env, { ...sim }, { ...limits });

    const taken = new Set(this.fixed.map((t) => t.p));
    this.groups = [];
    this.refused = new Map();
    this.seatedByHand = 0;
    for (const r of reservations) {
      const group = groupOf(r, sim);
      if (taken.has(r.id)) this.seatedByHand += +r.p > 0 ? +r.p : 0;
      else if (!group) this.refused.set(r.id, +r.p > 0 && Number.isFinite(+r.p) ? 'time' : 'people');
      else if (group.p <= this.places.capacity(group.room)) this.groups.push(group);
      else this.refused.set(r.id, 'room');
    }
  }

  get units() {
    return this.places.units;
  }

  missing() {
    const seated = new Set(this.units.flatMap((u) => u.chain.groups));
    return this.groups.filter((g) => !seated.has(g));
  }

  score() {
    return scoreOf(this.units, this.env.p.chair);
  }

  /** Whether an arrangement with this score leaves nothing to improve. */
  complete([people, divided]) {
    return -people === this.groups.reduce((s, g) => s + g.p, 0) && !divided;
  }

  /** The first plan: the chains largest first, those without room one group at a time. */
  *start(order) {
    const shared = this.groups.filter((g) => tableRange(single(g)).least === g.tv);
    const alone = this.groups.filter((g) => !shared.includes(g)).sort(byPeople);
    for (const g of alone) yield* this.places.seat(g, order);
    const left = [];
    for (const chain of buildChains(shared, this.env.p)) {
      if (!(yield* this.places.open(chain, chain.tv, order))) left.push(...chain.groups);
    }
    for (const g of left.sort(byPeople)) yield* this.places.seat(g, order);
  }

  /** One to four chains, half the time neighbours in the same room. */
  pick() {
    const { rnd, units } = this;
    const n = Math.min(units.length, 1 + Math.floor(rnd() * REMOVED));
    if (rnd() < 0.5) {
      const rest = [...units];
      return Array.from({ length: n }, () => rest.splice(Math.floor(rnd() * rest.length), 1)[0]);
    }
    if (!n) return [];
    const { merge } = this.env.p;
    const at = units.map(({ tables: [t] }, i) => ({
      i,
      room: roomOfTable(t, merge),
      x: t.x + widthOf(t) / 2,
      y: t.y + heightOf(t) / 2,
    }));
    const c = at[Math.floor(rnd() * at.length)];
    const far = (a) => (a.x - c.x) ** 2 + (a.y - c.y) ** 2;
    return at
      .filter((a) => a.room === c.room)
      .sort((a, b) => far(a) - far(b) || a.i - b.i)
      .slice(0, n)
      .map((a) => units[a.i]);
  }

  /** One round of the search: false when there was nothing on the tables before or after. */
  *round(i) {
    const order = i & 3;
    const saved = [...this.units];
    const score = this.score();
    const missing = this.missing();
    const removed = this.pick();
    this.places.take(removed);
    const back = removed.flatMap((u) => u.chain.groups).sort(byPeople);
    // Once more people are lost than were missing the round is worse whatever follows.
    let spare = missing.reduce((s, g) => s + g.p, 0);
    for (const g of [...missing.sort(byPeople), ...back]) {
      if (!(yield* this.places.seat(g, order))) spare -= g.p;
      if (spare < 0) break;
    }
    const any = saved.length > 0 || this.units.length > 0;
    if (lexLess(score, this.score())) this.places.restore(saved);
    return any;
  }

  /** The plan of the units as they are, records fixed first. */
  plan() {
    const seated = new Set(this.units.flatMap((u) => u.chain.groups.map((g) => g.id)));
    const taken = new Set(this.fixed.map((t) => t.p));
    const missing = this.reservations
      .filter((r) => !seated.has(r.id) && !taken.has(r.id))
      .map((r) => ({ id: r.id, why: this.refused.get(r.id) ?? 'room' }));
    const people = this.groups.reduce((s, g) => s + (seated.has(g.id) ? g.p : 0), this.seatedByHand);
    const tables = [...this.fixed.map((t) => structuredClone(t)), ...this.units.flatMap(records)];
    return { tables, missing, people, moves: [], work: this.places.work };
  }

  /**
   * Takes out what is wrong with the arrangement until the judge accepts it. A
   * warning that names no table sends the search back to the accepted
   * arrangement; before there is one, Judge.nearest chooses the unit to give up.
   * @returns {{plan:Plan,score:number[],units:object[]}|null} the arrangement now
   *   accepted, or null when the work ran out or the search went back
   */
  *proven(accepted) {
    const { places, judge } = this;
    for (;;) {
      if (accepted && places.spent) return null;
      places.charge(CHECK_COST);
      let { bad, about } = judge.analyze(this.units);
      yield* places.breathe();
      if (!bad.length && !about) {
        const plan = this.plan();
        places.charge(CHECK_COST);
        const verdict = judge.accepts(this.units, plan.tables);
        yield* places.breathe();
        if (verdict.ok) return { plan: { ...plan, work: places.work }, score: this.score(), units: [...this.units] };
        ({ bad, about } = verdict);
      }
      if (!bad.length) {
        if (accepted) {
          places.restore([...accepted.units]);
          return null;
        }
        bad = [judge.nearest(this.units, about)];
      }
      places.take(bad);
    }
  }
}

/**
 * Plans the evening. Yields a valid plan each time it finds a better one, the
 * first as soon as one exists, and null now and then so that a page can breathe.
 * Records with lock stay as they are and their groups are not planned again.
 * The first plan is always finished; only then does the limit of work apply.
 * @param {{reservations:object[],tables:object[],env:object,sim:{open:string,reset:number|string},
 *   limits:{stock:number|null,maxMoves:number|null},work:number,seed:number}} input
 *   env as for analyze, with the room order; work is the number of positions
 *   tried after the first plan before stopping, the checks counting as many,
 *   DEFAULT_WORK when not a finite number
 * @returns {Generator<Plan|null,Plan>} the best plan, with all the work done
 */
export function* planEvening(input) {
  const search = new Search(input);
  const { places } = search;
  let best = null;
  function* keep() {
    if (best && !lexLess(search.score(), best.score)) return;
    const found = yield* search.proven(best);
    if (!found || (best && !lexLess(found.score, best.score))) return;
    best = found;
    yield best.plan;
  }

  yield* search.start(0);
  yield* keep();
  places.budget = places.work + search.work;
  let empty = 0;
  for (let i = 1; !places.spent && !search.complete(best.score) && empty < EMPTY_ROUNDS; i++) {
    empty = (yield* search.round(i)) ? 0 : empty + 1;
    yield* places.breathe();
    yield* keep();
  }
  return { ...structuredClone(best.plan), work: places.work };
}

/**
 * Runs planEvening to the end.
 * @returns {{first:Plan,best:Plan}}
 */
export function solve(input) {
  const run = planEvening(input);
  let first = null;
  for (;;) {
    const { value, done } = run.next();
    if (done) return { first: first ?? value, best: value };
    first ??= value;
  }
}
