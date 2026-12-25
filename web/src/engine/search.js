// What the search of an evening works on: the groups of the input, chained on
// the tables and placed largest first, then taken away a few at a time.
import { interval } from '../evening/timeline.js';
import { lexLess, tableSpecs } from '../layout/specs.js';
import { seeded } from '../reservations/generate.js';
import { roomOfTable } from '../tables/place.js';
import { heightOf, widthOf } from '../tables/shape.js';
import { buildChains, groupOf } from './chains.js';
import { freePlaces, tile, wholeStands } from './fixed.js';
import { Judge, records } from './judge.js';
import { leanFor } from './lean.js';
import { Places, capacity } from './place.js';
import { tiedTo } from './ties.js';
import { scoreOf, single, tableRange } from './unit.js';

/** Work done on improving the first plan before the search stops. */
export const DEFAULT_WORK = 3000000;
/** Chains taken away at a time. */
const REMOVED = 4;
/** Rounds without a single table after which there is nothing to try. */
export const EMPTY_ROUNDS = 8;
/** What a group of input.must weighs besides its people: more than an evening has. */
export const MUST = 100000;

/**
 * @typedef {{tables:object[],missing:{id:number,why:'time'|'people'|'room'}[],people:number,moves:object[],work:number}} Plan
 * work is all the work done when the plan was yielded or returned.
 */

const byPeople = (a, b) => Math.ceil(b.p / b.tv) - Math.ceil(a.p / a.tv) || b.p - a.p || a.id - b.id;

export class Search {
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
    this.sim = { ...sim };
    this.limits = { ...limits };
    this.seed = seed;
    this.rnd = seeded(seed);
    /** Chains a round takes away, at most. */
    this.removed = REMOVED;
    // For this run the records tied to a fixed one are fixed too. They keep their
    // place in the input, and leave without the lock put on them here.
    const tied = tiedTo(tables);
    const held = tables.filter((t) => tied.has(t));
    this.lent = held.flatMap((t, i) => (t.lock ? [] : [i]));
    this.fixed = wholeStands(
      held.map((t) => (t.lock ? t : { ...t, lock: true })),
      tables,
    );
    this.work = Number.isFinite(work) ? work : DEFAULT_WORK;
    this.judge = new Judge(this.fixed, reservations, this.env, this.sim, this.limits);

    const taken = new Set(this.fixed.map((t) => t.p));
    this.groups = [];
    /** By reservation id, when each group holds its table. */
    this.spans = new Map(reservations.map((r) => [r.id, interval(r, sim)]));
    this.refused = new Map();
    this.seatedByHand = 0;
    for (const r of reservations) {
      const group = groupOf(r, sim);
      if (taken.has(r.id)) this.seatedByHand += +r.p > 0 ? +r.p : 0;
      else if (!group) this.refused.set(r.id, +r.p > 0 && Number.isFinite(+r.p) ? 'time' : 'people');
      else if (group.p <= capacity(this.env, group.room)) {
        // A group that must keep a table outweighs all the others together.
        this.groups.push({ ...group, w: group.p + (input.must?.has(r.id) ? MUST : 0) });
      } else this.refused.set(r.id, 'room');
    }
    // The aisles are chosen once, for the groups there are to place.
    const free = freePlaces(this.fixed, reservations, this.env, this.sim);
    this.places = new Places(this.env, this.fixed, limits.stock, free, leanFor(this.groups));
  }

  get units() {
    return this.places.units;
  }

  missing() {
    const seated = new Set(this.units.flatMap((u) => u.chain.groups));
    return this.groups.filter((g) => !seated.has(g));
  }

  score() {
    return scoreOf(this.units, this.env.p);
  }

  /** Whether some table can be ready for a second group. */
  reuses() {
    const last = Math.max(...this.groups.map((g) => g.from));
    return this.groups.some((g) => g.ready <= last);
  }

  /** Whether an arrangement with this score seats every group that can be placed. */
  everyone([people]) {
    return -people === this.groups.reduce((s, g) => s + g.w, 0);
  }

  /** Whether an arrangement with this score leaves nothing to improve. */
  complete(score) {
    return this.everyone(score) && !score[1];
  }

  /**
   * The first plan: the largest groups take the free time of the fixed tables,
   * the others are chained on new ones, those without room one group at a time.
   */
  *start(order) {
    const hosted = new Set([...this.groups].sort(byPeople).filter((g) => this.places.host(g)));
    const groups = this.groups.filter((g) => !hosted.has(g));
    const shared = groups.filter((g) => tableRange(single(g)).least === g.tv);
    const alone = groups.filter((g) => !shared.includes(g)).sort(byPeople);
    for (const g of alone) yield* this.places.seat(g, order);
    const left = [];
    for (const chain of buildChains(shared, this.env.p)) {
      if (!(yield* this.places.open(chain, chain.tv, order))) left.push(...chain.groups);
    }
    for (const g of left.sort(byPeople)) yield* this.places.seat(g, order);
  }

  /** A first plan that seats the groups one at a time, in this order. */
  *startIn(groups) {
    for (const g of groups) yield* this.places.seat(g, 0);
  }

  /** One to `removed` chains, half the time neighbours in the same room. */
  pick() {
    const { rnd, units } = this;
    const n = Math.min(units.length, 1 + Math.floor(rnd() * this.removed));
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
    let spare = missing.reduce((s, g) => s + g.w, 0);
    // Those that must keep a table go first.
    const next = [...missing.sort(byPeople), ...back];
    for (const g of [...next.filter((g) => g.w > MUST), ...next.filter((g) => g.w < MUST)]) {
      if (!(yield* this.places.seat(g, order))) spare -= g.w;
      if (spare < 0) break;
    }
    const any = saved.length > 0 || this.units.length > 0;
    if (lexLess(score, this.score())) this.places.restore(saved);
    return any;
  }

  /** The smallest table the group asks for. */
  specOf({ p, sh, cap }) {
    return tableSpecs({ p, sh, cap }, this.env.p)[0];
  }

  /**
   * The plan of these records, the fixed ones first, where the groups of the
   * units are seated. The records are this plan's own: the lock lent to some is
   * taken off them.
   */
  report(tables, units, moves) {
    for (const i of this.lent) delete tables[i].lock;
    const seated = new Set(units.flatMap((u) => u.chain.groups.map((g) => g.id)));
    const taken = new Set(this.fixed.map((t) => t.p));
    const missing = this.reservations
      .filter((r) => !seated.has(r.id) && !taken.has(r.id))
      .map((r) => ({ id: r.id, why: this.refused.get(r.id) ?? 'room' }));
    const people = this.groups.reduce((s, g) => s + (seated.has(g.id) ? g.p : 0), this.seatedByHand);
    return { tables, missing, people, moves, work: this.places.work };
  }

  /** The plan of the units as they are, records fixed first; the judge says what moves. */
  plan() {
    const { fixed, guests } = tile(this.fixed, this.units);
    const tables = [...fixed, ...this.units.flatMap((u) => guests.get(u) ?? records(u))];
    return this.report(tables, this.units, []);
  }
}
