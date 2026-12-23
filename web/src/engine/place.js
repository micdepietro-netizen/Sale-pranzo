// Puts the tables of the chains in the room. The search keeps one Space for
// each way of reserving the aisles and counts its work here: a position tested is 1.
import { moments } from '../evening/timeline.js';
import { roughCapacity } from '../layout/pack.js';
import { rowCapacity, rowsY } from '../layout/rows.js';
import { orientations, split, tableSpecs } from '../layout/specs.js';
import { QUADRATA, ROOMS } from '../plan/rooms.js';
import { fillOrder, roomGroup, roomGroups } from '../plan/rules.js';
import { roomOfTable } from '../tables/place.js';
import { chairZones, modulesOf, shape } from '../tables/shape.js';
import { fitsChain, joinChain } from './chains.js';
import { Space } from './space.js';

/** Work charged for taking a table out and putting one in, and for a new list of positions. */
const SWAP_COST = 250;
const LIST_COST = 1000;

/** Work between two pauses, with room for what one search may add before the next one. */
const BREATH = 40000;

/** How far the aisles are kept from the walls, in turn. */
const LEANS = [4, 0];

/** Shapes tried for a table, the best first. */
const SPECS = 3;

/** Seats of the largest table, and how many more tables than needed a divided group may get. */
const MAX_PER_TABLE = 26;
const MORE_TABLES = 6;

/** The fewest and the most tables of a chain. */
export function tableRange({ people, tv }) {
  const least = Math.max(tv, Math.ceil(people / MAX_PER_TABLE));
  return { least, most: Math.max(least, Math.min(least + MORE_TABLES, Math.floor(people / 6))) };
}

/**
 * @typedef {{chain:import('./chains.js').Chain,tables:object[]}} Unit the tables of a chain,
 * or the several tables of one divided group
 */

/** The chain of one group. */
export const single = (group) => joinChain({ groups: [], people: 0, room: -1, sh: 'A', cap: '', tv: group.tv }, group);

/** Seats planned at each table. */
export const seatsOf = (tables, { chair }) => tables.map((t) => chairZones(t, chair).length);

/** Whether the tables of a unit suit a chain as they are. */
function holds({ tables }, chain, p) {
  const parts = split(chain.people, tables.length);
  const seats = seatsOf(tables, p);
  const cap = chain.cap || (p.comfort === 'comodo' ? 'no' : '');
  return tables.every(
    (t, k) =>
      seats[k] >= parts[k] &&
      (chain.sh === 'A' || t.sh === chain.sh) &&
      (!cap || t.h.every((h) => h === +(cap === 'si'))) &&
      (chain.room < 0 || roomGroup(roomOfTable(t, p.merge), p) === roomGroup(chain.room, p)),
  );
}

/** Whether position a comes before b when scanning in this order. */
function before(a, b, order) {
  const d = order & 2 ? a.x - b.x || a.y - b.y : a.y - b.y || a.x - b.x;
  return order & 1 ? d > 0 : d < 0;
}

export class Places {
  /** fixed: tables that stay; stock: modules owned, null for no limit. */
  constructor(env, budget, fixed, stock) {
    this.env = env;
    this.budget = budget;
    this.spaces = LEANS.map(() => null);
    this.tables = [];
    this.lists = new Set();
    // Space.find adds the positions it tests to n: the other costs go there too.
    this.counter = { n: 0 };
    this.breathed = 0;
    this.rowYs = env.p.rows ? rowsY(env.p) : [];
    this.order = fillOrder(env.order, ROOMS);
    this.largest = Math.max(...roomGroups(this.order, env.p).map((g) => roughCapacity(g, env.zones)));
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

  /** Yields null when enough work has gone by since the last time. */
  *breathe() {
    if (this.work - this.breathed < BREATH) return;
    this.breathed = this.work;
    yield null;
  }

  add(tables) {
    for (const t of tables) {
      this.tables.push(t);
      this.spaces.forEach((space) => space?.add(t));
    }
  }

  remove(tables) {
    for (const t of tables) {
      this.charge(SWAP_COST);
      this.tables.splice(this.tables.lastIndexOf(t), 1);
      this.spaces.forEach((space) => space?.remove(t));
    }
  }

  #space(lean) {
    if (!this.spaces[lean]) {
      const space = new Space(this.env, LEANS[lean]);
      this.tables.forEach((t) => space.add(t));
      this.spaces[lean] = space;
    }
    return this.spaces[lean];
  }

  #find(spec, r, { lean, order }) {
    const key = [lean, r, spec.sh, spec.k, spec.a, spec.rot, spec.mir, spec.h, order & 2].join();
    if (!this.lists.has(key)) {
      this.lists.add(key);
      this.charge(LIST_COST);
    }
    return this.#space(lean).find(spec, r, order, this.counter);
  }

  /** The room groups the chain may go to: the requested room first, then those joined to it. */
  #rooms({ room }) {
    const { p } = this.env;
    const rooms =
      room < 0 ? this.order : [room, ...this.order.filter((r) => r !== room && roomGroup(r, p) === roomGroup(room, p))];
    return roomGroups(rooms, p);
  }

  /** A position in room r for one of the specs, the first spec that has one. */
  *#one(specs, r, variant, modules) {
    for (const spec of specs) {
      if (shape(spec).n > modules) continue;
      let best = null;
      for (const [rot, mir] of orientations(spec)) {
        if (this.spent) return null;
        const t = this.#find({ ...spec, rot, mir }, r, variant);
        yield* this.breathe();
        if (!t) continue;
        // Straight tables of the Quadrata go on its rows when they can.
        if (r === QUADRATA && t.sh === 'I' && !rot && this.rowYs.includes(t.y)) return t;
        if (!best || before(t, best, variant.order)) best = t;
      }
      if (best) return best;
    }
    return null;
  }

  /**
   * Places the n tables of a chain, all in one room group, within the stock.
   * @returns {object[]|null} the tables, added to the spaces; null and nothing added when they do not fit
   */
  *#place(chain, n, variant) {
    const used = this.units.flatMap((u) => u.tables).flatMap(modulesOf).length;
    const { p, zones } = this.env;
    const { people } = chain;
    const { most } = tableRange(chain);
    const parts = split(people, n);
    for (const rooms of this.#rooms(chain)) {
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
          got = yield* this.#one(specs, r, variant, left);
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

  /** Puts a chain on new tables of its own, n of them; false when they do not fit. */
  *open(chain, n, variant) {
    const tables = yield* this.#place(chain, n, variant);
    if (tables) this.units.push({ chain, tables });
    return !!tables;
  }

  /** Lets the group share the tables where it leaves fewest seats empty. */
  #join(group) {
    const { p } = this.env;
    let best = null;
    this.units.forEach((unit, i) => {
      const { chain, tables } = unit;
      if (tables.length !== chain.tv || !fitsChain(chain, group, p)) return;
      const joined = joinChain(chain, group);
      if (!holds(unit, joined, p)) return;
      const empty = seatsOf(tables, p).reduce((s, n) => s + n, 0) - group.p;
      if (!best || empty < best.empty) best = { i, empty, unit: { chain: joined, tables } };
    });
    if (best) this.units[best.i] = best.unit;
    return !!best;
  }

  /** Seats one group: with others, on a table of its own or divided over more. */
  *seat(group, variant) {
    if (this.#join(group)) return;
    const chain = single(group);
    const { least, most } = tableRange(chain);
    for (let n = least; n <= most && !this.spent; n++) {
      if (yield* this.open(chain, n, variant)) return;
    }
  }

  /** Takes units away, with their tables. */
  take(units) {
    for (const u of units) this.remove(u.tables);
    this.units = this.units.filter((u) => !units.includes(u));
  }

  /** Goes back to an earlier list of units, moving only the tables that changed. */
  restore(units) {
    const then = new Set(units.map((u) => u.tables));
    const now = new Set(this.units.map((u) => u.tables));
    for (const u of this.units) if (!then.has(u.tables)) this.remove(u.tables);
    for (const u of units) if (!now.has(u.tables)) this.add(u.tables);
    this.units = units;
  }
}
