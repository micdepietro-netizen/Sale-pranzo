// Puts the tables of the chains in the room. The search keeps one Space for the
// whole run and counts its work here: a position tested is 1.
import { moments } from '../evening/timeline.js';
import { roughCapacity } from '../layout/pack.js';
import { rowCapacity, rowsY } from '../layout/rows.js';
import { orientations, split, tableSpecs } from '../layout/specs.js';
import { QUADRATA, ROOMS } from '../plan/rooms.js';
import { SPECS, fillOrder, roomGroup, roomGroups } from '../plan/rules.js';
import { modulesOf, shape } from '../tables/shape.js';
import { fitsChain, joinChain } from './chains.js';
import { onFixed } from './fixed.js';
import { Space } from './space.js';
import { holds, seatsOf, single, tableRange } from './unit.js';

/** @typedef {import('./unit.js').Unit} Unit */

/** Work charged for taking a table out and putting one in, and for a new list of positions. */
const SWAP_COST = 250;
const LIST_COST = 150;

/** Work between two pauses, with room for the largest step, a full analyze, before the next one. */
const BREATH = 20000;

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

/** Whether position a comes before b when scanning in this order. */
function before(a, b, order) {
  const d = order & 2 ? a.x - b.x || a.y - b.y : a.y - b.y || a.x - b.x;
  return order & 1 ? d > 0 : d < 0;
}

/** The room groups a request may go to: the requested room first, then those joined to it. */
function roomsFor(p, order, room) {
  const rooms = room < 0 ? order : [room, ...order.filter((r) => r !== room && roomGroup(r, p) === roomGroup(room, p))];
  return roomGroups(rooms, p);
}

/** The people of the largest room group a request may go to. */
export function capacity(env, room) {
  const sets = roomsFor(env.p, fillOrder(env.order, ROOMS), room);
  return Math.max(...sets.map((rooms) => roughCapacity(rooms, env.zones)));
}

export class Places {
  /**
   * fixed: tables that stay; stock: modules owned, null for no limit; free: see
   * freePlaces; lean: see leanFor.
   */
  constructor(env, fixed, stock, free = [], lean = LEAN) {
    this.env = env;
    this.free = free;
    // No limit until the search sets one.
    this.budget = Infinity;
    // Whether a group takes any number of tables of one room before the next room is looked at.
    this.byRoom = false;
    this.space = new Space(env, lean);
    this.lists = new Set();
    // Shape and room pairs with no position left: true until a table is taken out.
    this.failed = new Set();
    // Space.find adds the positions it tests to n: the other costs go there too.
    this.counter = { n: 0 };
    this.breathed = 0;
    this.rowYs = env.p.rows ? rowsY(env.p) : [];
    this.order = fillOrder(env.order, ROOMS);
    const standing = moments(fixed).map(({ idx }) => idx.reduce((n, i) => n + modulesOf(fixed[i]).length, 0));
    this.stock = stock == null ? Infinity : stock - Math.max(...standing);
    /** @type {Unit[]} replaced, never changed: restore() compares their tables. */
    this.units = [];
    this.add(fixed);
  }

  get work() {
    return this.counter.n;
  }

  get spent() {
    return this.counter.n >= this.budget;
  }

  charge(cost) {
    this.counter.n += cost;
  }

  /** Yields null when enough work has gone by since the last time, at least `least`. */
  *breathe(least = BREATH) {
    if (this.work - this.breathed < least) return;
    this.breathed = this.work;
    yield null;
  }

  add(tables) {
    for (const t of tables) this.space.add(t);
  }

  remove(tables) {
    for (const t of tables) {
      this.charge(SWAP_COST);
      this.space.remove(t);
      this.failed.clear();
    }
  }

  #find(spec, r, order) {
    // Whatever the order of the scan, what found nothing finds nothing while tables are only added.
    const tried = [r, spec.sh, spec.k, spec.a, spec.rot, spec.mir, spec.h, spec.in].join();
    if (this.failed.has(tried)) return null;
    const key = [r, spec.sh, spec.k, spec.a, spec.rot, spec.mir, spec.h, order & 2].join();
    if (!this.lists.has(key)) {
      this.lists.add(key);
      this.charge(LIST_COST);
    }
    const found = this.space.find(spec, r, order, this.counter);
    if (!found) this.failed.add(tried);
    return found;
  }

  #rooms(room) {
    return roomsFor(this.env.p, this.order, room);
  }

  /** A position in room r for one of the specs, the first spec that has one. */
  *#one(specs, r, order, modules) {
    for (const spec of specs) {
      if (shape(spec).n > modules) continue;
      let best = null;
      for (const [rot, mir] of orientations(spec)) {
        if (this.spent) return null;
        const t = this.#find({ ...spec, rot, mir }, r, order);
        yield* this.breathe();
        if (!t) continue;
        // Straight tables of the Quadrata go on its rows when they can.
        if (r === QUADRATA && t.sh === 'I' && !rot && this.rowYs.includes(t.y)) return t;
        if (!best || before(t, best, order)) best = t;
      }
      if (best) return best;
    }
    return null;
  }

  /**
   * Places the n tables of a chain, all in one room group, within the stock.
   * @returns {object[]|null} the tables, added to the spaces; null and nothing added when they do not fit
   */
  *#place(chain, n, order, roomSets) {
    // Fixed tables taken by the units are in the stock already.
    const used = this.units.flatMap((u) => (u.places ? [] : u.tables)).reduce((sum, t) => sum + shape(t).n, 0);
    const { p, zones } = this.env;
    const { people } = chain;
    const { most } = tableRange(chain);
    const parts = split(people, n);
    for (const rooms of roomSets) {
      if (roughCapacity(rooms, zones) < people) continue;
      // Large tables stay out of the Quadrata when more of them would fit its rows.
      const rows = p.rows && rooms.includes(QUADRATA);
      if (rows && Math.ceil(people / n) > rowCapacity(p) && Math.ceil(people / most) <= rowCapacity(p)) continue;
      const placed = [];
      let left = this.stock - used;
      for (const part of parts) {
        const specs = tableSpecs({ p: part, sh: chain.sh, cap: chain.cap }, p).slice(0, SPECS);
        let got = null;
        for (const r of rooms) {
          got = yield* this.#one(specs, r, order, left);
          if (got) break;
        }
        if (!got) break;
        left -= shape(got).n;
        this.add([got]);
        placed.push(got);
      }
      if (placed.length === n) return placed;
      this.remove(placed);
    }
    return null;
  }

  /**
   * Puts a chain on new tables of its own, n of them; false when they do not fit.
   * roomSets: the room groups to try, those of its request if not given.
   */
  *open(chain, n, order, roomSets = this.#rooms(chain.room)) {
    const tables = yield* this.#place(chain, n, order, roomSets);
    if (tables) this.units.push({ chain, tables });
    return !!tables;
  }

  /** Lets the group share the tables where it leaves fewest seats empty. */
  #join(group) {
    const { p } = this.env;
    let best = null;
    this.units.forEach((unit, i) => {
      const { chain, tables, places } = unit;
      if (places || tables.length !== chain.tv || !fitsChain(chain, group, p)) return;
      const joined = joinChain(chain, group);
      if (!holds(unit, joined, p)) return;
      const empty = seatsOf(tables, p).reduce((s, n) => s + n, 0) - group.p;
      if (!best || empty < best.empty) best = { i, empty, unit: { chain: joined, tables } };
    });
    if (best) this.units[best.i] = best.unit;
    return !!best;
  }

  /** Puts the group on fixed tables in their free time; false when none will do. */
  host(group) {
    const unit = this.free.length && onFixed(this.free, this.units, group, this.#rooms(group.room), this.env.p);
    if (unit) this.units.push(unit);
    return !!unit;
  }

  /**
   * Seats one group: on a fixed table, with others, on a table of its own or divided over more.
   * @returns {boolean} false when it found no place
   */
  *seat(group, order) {
    if (this.host(group) || this.#join(group)) return true;
    const chain = single(group);
    const { least, most } = tableRange(chain);
    const sets = this.#rooms(chain.room);
    for (const roomSets of this.byRoom ? sets.map((set) => [set]) : [sets]) {
      for (let n = least; n <= most && !this.spent; n++) {
        if (yield* this.open(chain, n, order, roomSets)) return true;
      }
    }
    return false;
  }

  /** Takes units away, with their tables; the fixed ones stay where they are. */
  take(units) {
    for (const u of units) {
      // Charged all the same: work is what ends the search.
      if (u.places) this.charge(SWAP_COST * u.tables.length);
      else this.remove(u.tables);
    }
    this.units = this.units.filter((u) => !units.includes(u));
  }

  /** Goes back to an earlier list of units, moving only the tables that changed. */
  restore(units) {
    const then = new Set(units.map((u) => u.tables));
    const now = new Set(this.units.map((u) => u.tables));
    for (const u of this.units) if (!u.places && !then.has(u.tables)) this.remove(u.tables);
    for (const u of units) if (!u.places && !now.has(u.tables)) this.add(u.tables);
    this.units = units;
  }
}
