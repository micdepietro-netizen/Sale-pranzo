// Builds the evening one group at a time, by arrival, on tables that are used
// again, joined and split as it goes. Tried when the search leaves someone out,
// and repeated with other choices: the best plan wins.
import { clone } from '../core/clone.js';
import { moments } from '../evening/timeline.js';
import { lexLess } from '../layout/specs.js';
import { seeded } from '../reservations/generate.js';
import { modulesOf, placeKey, shape } from '../tables/shape.js';
import { byArrival } from './chains.js';
import { byPlace, chairCounter, reused } from './existing.js';
import { tile } from './fixed.js';
import { records } from './judge.js';
import { COST } from './places.js';
import { CHECK_COST } from './prove.js';
import { reshapeFor } from './reshape.js';
import { scoreOf, single, tableRange } from './unit.js';

/** The most work of the search that all the builds together may take. */
export const ARRIVAL_WORK = 1000000;
/** Builds after the first one. */
export const REBUILDS = 24;

// The ways a group is offered a table, in the order they are tried: a ready table
// of its size, tables joined or split, a new one, a ready table that is larger.
const OPTIONS = [
  ['ready', 'joined', 'new', 'larger'],
  ['ready', 'new', 'joined', 'larger'],
  ['larger', 'joined', 'new'],
];

/**
 * The records of one build. The search's places are used and left as they were:
 * the units on fixed tables are its own, and its space holds, by turns, the
 * tables of the build or none of them.
 */
class Build {
  constructor(search) {
    this.search = search;
    /** Records of the tables that are not fixed. */
    this.own = [];
    /** One for each seated group, with the tables it got: what the score reads. */
    this.units = [];
    this.shown = new Map();
  }

  /** All the records: the fixed ones, the guests on them, then the others. */
  tables() {
    const { fixed, guests } = tile(this.search.fixed, this.search.places.units);
    this.hosted = new Set([...fixed, ...[...guests.values()].flat()]);
    return [...this.hosted, ...this.own];
  }

  /** Leaves in the space the tables of these records, one for each place. */
  show(list) {
    const { places } = this.search;
    const want = new Map(list.map((t) => [placeKey(t), t]));
    for (const [key, t] of this.shown) {
      if (want.has(key)) continue;
      places.remove([t]);
      this.shown.delete(key);
    }
    for (const [key, t] of want) {
      if (this.shown.has(key)) continue;
      places.add([t]);
      this.shown.set(key, t);
    }
  }

  /** A table already there, at most `excess` modules larger than the group needs. */
  ready(group, excess) {
    if (!this.own.length) return false;
    const { env } = this.search;
    const { places } = this.search;
    places.charge(COST.record * this.own.length);
    const there = {
      tables: this.own,
      places: byPlace(this.own),
      chairs: chairCounter(this.own, env),
      groups: this.search.spans,
      fixedOwn: new Set(),
      p: env.p,
    };
    const need = shape(this.search.specOf(group)).n;
    for (const list of reused(there, group)) {
      const table = list.at(-1);
      if (shape(table).n - need > excess) continue;
      this.own = list;
      this.units.push({ chain: single(group), tables: [table] });
      return true;
    }
    return false;
  }

  *joined(group) {
    const { env, sim, limits, places } = this.search;
    this.show([]);
    // The largest step of a build: it starts with a whole pause before it.
    yield* places.breathe(1);
    const all = this.tables();
    const out = reshapeFor(group, all, { env, sim, limits, space: places.space, counter: places.counter });
    if (!out) return false;
    this.own = out.filter((t) => !this.hosted.has(t));
    this.units.push({ chain: single(group), tables: out.filter((t) => t.p === group.id) });
    return true;
  }

  /** New tables, standing all evening where no table of the build ever stands. */
  *new(group, order) {
    const { places } = this.search;
    this.show(this.own);
    const standing = moments(this.own).map(({ idx }) => idx.reduce((n, i) => n + modulesOf(this.own[i]).length, 0));
    const { stock } = places;
    places.stock = stock - Math.max(...standing);
    const chain = single(group);
    const { least, most } = tableRange(chain);
    let found = false;
    for (let n = least; n <= most && !found && !places.spent; n++) found = yield* places.open(chain, n, order);
    places.stock = stock;
    if (!found) return false;
    const unit = places.units.at(-1);
    places.units = places.units.slice(0, -1);
    this.units.push(unit);
    // They are in the space already.
    const added = records(unit);
    added.forEach((t, i) => this.shown.set(placeKey(t), unit.tables[i]));
    this.own = [...this.own, ...added];
    return true;
  }

  /** Seats the group in the first way that has a place; false when none has. */
  *seat(group, options, order) {
    if (this.search.places.host(group)) {
      this.units.push(this.search.places.units.at(-1));
      return true;
    }
    for (const way of options) {
      if (way === 'new') {
        if (yield* this.new(group, order)) return true;
      } else if (way === 'joined') {
        if (yield* this.joined(group)) return true;
      } else if (this.ready(group, way === 'ready' ? 0 : Infinity)) return true;
    }
    return false;
  }
}

/** Pays the check of a list, one layout of the room at a time, with pauses; false when it costs too much. */
function* afford(places, list) {
  const layouts = moments(list).length;
  if (places.work + CHECK_COST * layouts > places.budget) return false;
  for (let k = 0; k < layouts; k++) {
    places.charge(CHECK_COST);
    yield* places.breathe();
  }
  return true;
}

/**
 * The plans built by arrival, each better than the one before and than `score`.
 * @param {object} search the Search of plan.js, whose units are taken out and put back
 * @param {number[]} score of the best plan so far, as [-people, moves, divided, empty seats]
 * @param {(plan:object,score:number[])=>Generator} offer called with each better plan
 */
export function* builtByArrival(search, score, offer) {
  const { places, judge, env } = search;
  const saved = [...places.units];
  const { budget } = places;
  places.budget = Math.min(budget, places.work + ARRIVAL_WORK);
  places.take(saved);
  const rnd = seeded(search.seed);
  const groups = [...search.groups].sort(byArrival);
  const total = groups.reduce((s, g) => s + g.p, 0);
  let best = score;
  let left = [];
  for (let i = 0; i <= REBUILDS && !places.spent && -best[0] < total; i++) {
    let order = groups;
    let options = OPTIONS[0];
    let scan = 0;
    if (i) {
      // Every second time those left out by the last build go first; the other
      // times the options and the scan of the room change. One swap in both.
      order = i % 2 ? [...groups] : [...left, ...groups.filter((g) => !left.includes(g))];
      if (order.length > 1) {
        const j = Math.floor(rnd() * (order.length - 1));
        [order[j], order[j + 1]] = [order[j + 1], order[j]];
      }
      if (i % 2) {
        options = OPTIONS[Math.floor(rnd() * OPTIONS.length)];
        scan = Math.floor(rnd() * 4);
      }
    }
    const build = new Build(search);
    left = [];
    // A build that has already left out more people than the best plan cannot win.
    let spare = total + best[0];
    for (const group of order) {
      if (places.spent || spare < 0) break;
      if (!(yield* build.seat(group, options, scan))) {
        left.push(group);
        spare -= group.p;
      }
      yield* places.breathe();
    }
    const [people, divided, empty] = scoreOf(build.units, env.p);
    // With no move at all: if even that does not win, the check is not worth its cost.
    if (spare >= 0 && !places.spent && lexLess([people, 0, divided, empty], best)) {
      const list = build.tables();
      if (yield* afford(places, list)) {
        const verdict = judge.verdict(list);
        const found = [people, verdict.moves.length, divided, empty];
        if (verdict.ok && lexLess(found, best)) {
          best = found;
          yield* offer(search.report(clone(list), build.units, verdict.moves), found);
        }
      }
    }
    build.show([]);
    places.take([...places.units]);
  }
  places.budget = budget;
  places.restore(saved);
}
