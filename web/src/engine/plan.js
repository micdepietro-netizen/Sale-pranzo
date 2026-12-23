// The plan of an evening. The groups are chained on the tables and placed
// largest first; then, until the work is used up, a few chains are taken away
// and placed again, and the result is kept when it is not worse. All tables
// stand from before opening to the end. The same input gives the same plan.
import { lexLess } from '../layout/specs.js';
import { seeded } from '../reservations/generate.js';
import { roomOfTable } from '../tables/place.js';
import { heightOf, widthOf } from '../tables/shape.js';
import { buildChains, groupOf } from './chains.js';
import { Judge } from './judge.js';
import { Places, seatsOf, single, tableRange } from './place.js';

/** Work done before the search stops. */
export const DEFAULT_WORK = 3000000;
/** Work charged for a full analyze. */
const CHECK_COST = 20000;

/** Chains taken away at a time. */
const REMOVED = 4;

/** Rounds without a single table after which there is nothing to try. */
const EMPTY_ROUNDS = 8;

/** @typedef {{tables:object[],missing:{id:number,why:'time'|'people'|'room'}[],people:number,moves:object[],work:number}} Plan */

const byPeople = (a, b) => Math.ceil(b.p / b.tv) - Math.ceil(a.p / a.tv) || b.p - a.p || a.id - b.id;

/** The records of a unit: at each table, one group after the other. */
function records({ chain, tables }) {
  const { groups } = chain;
  return tables.flatMap((t) =>
    groups.map((g, i) => ({
      ...t,
      h: [...t.h],
      p: g.id,
      ...(i > 0 && { s: groups[i - 1].ready }),
      ...(i < groups.length - 1 && { e: g.ready }),
    })),
  );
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
    this.fixed = tables.filter((t) => t.lock);
    this.places = new Places(this.env, work, this.fixed, limits.stock);
    this.judge = new Judge(this.fixed, reservations, this.env, { ...sim }, { ...limits });

    const taken = new Set(this.fixed.map((t) => t.p));
    this.groups = [];
    this.refused = new Map();
    this.seatedByHand = 0;
    for (const r of reservations) {
      const group = groupOf(r, sim);
      if (taken.has(r.id)) this.seatedByHand += +r.p > 0 ? +r.p : 0;
      else if (!group) this.refused.set(r.id, +r.p > 0 && Number.isFinite(+r.p) ? 'time' : 'people');
      else if (group.p <= this.places.largest) this.groups.push(group);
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

  /** Smaller is better: people left out, groups divided beyond need, empty seats. No table moves. */
  score() {
    let people = 0;
    let divided = 0;
    let empty = 0;
    for (const u of this.units) {
      const seats = seatsOf(u.tables, this.env.p).reduce((s, n) => s + n, 0);
      for (const g of u.chain.groups) {
        people += g.p;
        empty += seats - g.p;
      }
      if (u.tables.length > tableRange(u.chain).least) divided++;
    }
    return [-people, divided, empty];
  }

  done() {
    return !this.missing().length && !this.score()[1];
  }

  /** The first plan: the chains largest first, those without room one group at a time. */
  *start(variant) {
    const shared = this.groups.filter((g) => tableRange(single(g)).least === g.tv);
    const alone = this.groups.filter((g) => !shared.includes(g)).sort(byPeople);
    for (const g of alone) yield* this.places.seat(g, variant);
    const left = [];
    for (const chain of buildChains(shared, this.env.p)) {
      if (!(yield* this.places.open(chain, chain.tv, variant))) left.push(...chain.groups);
    }
    for (const g of left.sort(byPeople)) yield* this.places.seat(g, variant);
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
    const variant = { lean: i & 1, order: (i >> 1) & 3 };
    const saved = [...this.units];
    const score = this.score();
    const missing = this.missing();
    const removed = this.pick();
    this.places.take(removed);
    for (const g of missing.sort(byPeople)) yield* this.places.seat(g, variant);
    for (const g of removed.flatMap((u) => u.chain.groups).sort(byPeople)) yield* this.places.seat(g, variant);
    const any = saved.length > 0 || this.units.length > 0;
    if (lexLess(score, this.score())) this.places.restore(saved);
    return any;
  }

  /** The units whose tables the warnings of one full analyze concern, or null when there are none. */
  culprits() {
    const placed = this.units.flatMap((unit) => {
      const { id } = [...unit.chain.groups].sort(byPeople)[0];
      return unit.tables.map((table) => ({ unit, table, id }));
    });
    this.places.charge(CHECK_COST);
    const { bad, other } = this.judge.analyze(placed);
    if (bad.length) return [...new Set(bad.map((i) => placed[i].unit))];
    // A warning that names no new table: give up the latest one.
    return other ? this.units.slice(-1) : null;
  }

  /** The plan of the units as they are, records fixed first. */
  plan() {
    const seated = new Set(this.units.flatMap((u) => u.chain.groups.map((g) => g.id)));
    const taken = new Set(this.fixed.map((t) => t.p));
    const missing = this.reservations
      .filter((r) => !seated.has(r.id) && !taken.has(r.id))
      .map((r) => ({ id: r.id, why: this.refused.get(r.id) ?? 'room' }));
    const people = this.groups.reduce((s, g) => s + (seated.has(g.id) ? g.p : 0), this.seatedByHand);
    const tables = [...this.fixed, ...this.units.flatMap(records)];
    return { tables, missing, people, moves: [], work: this.places.work };
  }

  /**
   * Takes away what has warnings and returns the plan, with its score, or null
   * when the work ran out or the judge refuses it.
   */
  *proven() {
    for (;;) {
      if (this.places.spent) return null;
      const bad = this.culprits();
      yield* this.places.breathe();
      if (!bad) break;
      this.places.take(bad);
    }
    const plan = this.plan();
    this.places.charge(CHECK_COST);
    const ok = this.judge.accepts(plan.tables);
    yield* this.places.breathe();
    return ok ? { plan, score: this.score() } : null;
  }
}

/**
 * Plans the evening. Yields a valid plan each time it finds a better one, the
 * first as soon as one exists, and null now and then so that a page can breathe.
 * Records with lock stay as they are and their groups are not planned again.
 * @param {{reservations:object[],tables:object[],env:object,sim:{open:string,reset:number|string},
 *   limits:{stock:number|null,maxMoves:number|null},work:number,seed:number}} input
 *   env as for analyze, with the room order; work is the number of positions
 *   tried before stopping, the checks counting as many
 * @returns {Generator<Plan|null,Plan>} the best plan, with all the work done
 */
export function* planEvening(input) {
  const search = new Search(input);
  const { places } = search;
  let best = null;
  function* keep() {
    if (best && !lexLess(search.score(), best.score)) return;
    const found = yield* search.proven();
    if (!found || (best && !lexLess(found.score, best.score))) return;
    best = found;
    yield best.plan;
  }

  yield* search.start({ lean: 0, order: 0 });
  yield* keep();
  let empty = 0;
  for (let i = 1; !places.spent && !(best && search.done()) && empty < EMPTY_ROUNDS; i++) {
    empty = (yield* search.round(i)) ? 0 : empty + 1;
    yield* places.breathe();
    yield* keep();
  }
  if (!best) {
    // Nothing passed the checks in time: the fixed tables alone are always a plan.
    places.take(places.units);
    best = { plan: search.plan() };
    yield best.plan;
  }
  return { ...best.plan, work: places.work };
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
