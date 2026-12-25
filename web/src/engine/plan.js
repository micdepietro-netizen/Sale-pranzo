// The plan of an evening. The groups are chained on the tables and placed
// largest first; then, until the work is used up, a few chains are taken away
// and placed again, and the result is kept when it is not worse. In the search
// all tables stand from before opening to the end; only a plan that leaves
// someone out is then built again by arrival, joining and splitting them
// during service (arrival.js). The same input gives the same plan.
import { clone } from '../core/clone.js';
import { lexLess } from '../layout/specs.js';
import { accessWidth, seatGap } from '../plan/rules.js';
import { ARRIVAL_WORK, builtByArrival } from './arrival.js';
import { throughDone } from './done.js';
import { fromNow } from './live.js';
import { againstWall } from './last.js';
import { proven } from './prove.js';
import { EMPTY_ROUNDS, Search } from './search.js';
import { Space } from './space.js';
import { STARTS_WORK, otherStarts } from './starts.js';

export { DEFAULT_WORK } from './search.js';

/** Work without a better arrangement after which the search ends. */
export const IDLE_WORK = 1500000;

/** The same when the evening is then built by arrival, which finds what more rounds would not. */
export const IDLE_BEFORE_BUILD = 500000;

/**
 * Plans the evening. Yields a valid plan each time it finds a better one, the
 * first as soon as one exists, and null now and then so that a page can breathe.
 * Records with lock are fixed tables: place, shape and group stay, and their
 * groups are not planned again. For the run, what they are tied to is fixed too
 * (tiedTo): the other tables of their groups, and the records within 200 cm set
 * up or taken apart at the same minute, and so on; these come out without lock.
 * The free time of all of them is offered to other groups, on records without
 * lock at the same place; only their s and e change, and they never leave out
 * the time of their own group. An s or e that
 * meets another record of the same table, locked or not, is a change of group:
 * the table stands on, and the fixed record covers that time when nobody else
 * does. Otherwise the table is set up or taken apart then, and is offered only
 * while it stands. One with a warning of its own is not offered at all.
 * The records without lock must be passed too: without them shared tables look
 * like tables set up during service, and many people lose their place. A stock
 * warning caused only by widening is accepted: those tables were in the input.
 * Planning again may leave out a group that had a table in the input: it is then
 * in missing with 'room'. The page must compare before applying such a plan.
 * The aisles may run along the walls only when the groups are large (leanFor).
 * The first plan is always finished; only then does the limit of work apply.
 * When the side passage is wider than the gap, a first plan with that much between
 * the tables is tried too, and the better of the two goes on.
 * A first plan room by room follows when something is left to improve.
 * The search ends after IDLE_WORK without a better arrangement. If someone is
 * then still out for lack of room, it starts again from other first plans
 * (starts.js), until everyone is seated or their own work is used up. When it
 * leaves a group out, and tables can be used again, the evening is also built by
 * arrival, with at most ARRIVAL_WORK of the same work. That build comes early,
 * after only IDLE_BEFORE_BUILD without a better arrangement; if it still leaves
 * someone out, the rounds then go on until IDLE_WORK in all. A plan is better with
 * more people, then fewer moves, fewer divided groups and fewer empty seats.
 * @param {{reservations:object[],tables:object[],env:object,sim:{open:string,reset:number|string},
 *   limits:{stock:number|null,maxMoves:number|null},work:number,seed:number,starts?:boolean}} input
 *   starts: false leaves out the other starts; env as for analyze, with the room
 *   order; now is the present minute when the evening is in progress (live.js):
 *   groups at a table and all that happened before now stay, groups gone are not
 *   planned, and during service (evening/now.js) a group gets at most one table
 *   from storage, a divided one those it asked for. Groups left out at the end are tried against the wall
 *   (last.js): their ids are in plan.wall. work is the number of positions tried
 *   after the first plan before stopping, the checks counting as many,
 *   DEFAULT_WORK when not a finite number; the other starts may take twice as
 *   much, at most STARTS_WORK
 * @returns {Generator<Plan|null,Plan>} the best plan, with all the work done
 */
export function* planEvening(input) {
  return yield* throughDone(input, planned);
}

/** planEvening on records without moves marked as done to read (done.js). */
function* planned(input) {
  if (input.now != null) return yield* fromNow(input, planEvening);
  const asked = copyOf(input);
  const { plan, alone } = yield* fromNothing(input, asked);
  const found = yield* againstWall(asked, plan);
  if (alone === plan) return found;
  // The wall may give more to what the search alone had found: never seat fewer than it.
  const before = yield* againstWall(asked, alone);
  // Those who must keep a table count before the people, as in the search.
  const held = ({ tables }) => new Set(tables.map((t) => t.p).filter((p) => input.must?.has(p))).size;
  const better = held(before) - held(found) || before.people - found.people;
  const chosen = better > 0 ? { ...before, work: plan.work } : found;
  // With tables to keep, the plan of the search alone may be the better one once repaired.
  return input.must ? { ...chosen, alone: before } : chosen;
}

/** What the other starts and the wall read once the search is over: the panel changes the input during the pauses. */
function copyOf({ reservations, tables, env, sim, limits, ...rest }) {
  return {
    ...rest,
    tables: tables.map((t) => ({ ...t })),
    reservations: reservations.map((r) => ({ ...r })),
    env: { ...env, p: { ...env.p }, zones: (env.zones || []).map((z) => [...z]) },
    sim: { ...sim },
    limits: { ...limits },
  };
}

/**
 * planEvening before the wall; asked is the copy of the input. alone is the plan
 * without the other starts, plan itself when they found nothing better.
 */
function* fromNothing(input, asked) {
  const search = new Search(input);
  const { places } = search;
  // The best arrangement of the search, and the best plan yielded: its tables
  // may be joined or split during service, the search knows nothing of that.
  let base = null;
  let best = null;
  function* offer(plan, score) {
    if (best && !lexLess(score, best.score)) return;
    best = { plan, score };
    yield plan;
  }
  function* keep() {
    if (base && !lexLess(search.score(), base.score)) return;
    const found = yield* proven(search, base);
    if (!found) return;
    base = found;
    const [people, divided, empty] = found.score;
    // Fixed tables may move during service by themselves: those moves count too.
    yield* offer(found.plan, [people, found.plan.moves.length, divided, empty]);
  }
  // A side passage wider than the gap leaves tables nobody can reach. A second
  // first plan keeps that much between all of them. The search goes on in its
  // Space unless the usual one has the better plan: at equal score everything
  // placed there can be reached.
  function* apart() {
    const { p } = search.env;
    if (accessWidth(p) <= seatGap(p)) return;
    const was = base;
    base = null;
    places.take([...search.units]);
    const wide = new Space(search.env, places.lean, accessWidth(p));
    search.fixed.forEach((t) => wide.add(t));
    const usual = places.swap(wide);
    yield* search.start(0);
    yield* keep();
    if (lexLess(was.score, base.score)) {
      base = was;
      places.take([...search.units]);
      places.swap(usual);
    }
    places.restore([...base.units]);
  }
  // A second first plan, room by room: the search goes on from the better of the two.
  function* again() {
    places.take([...search.units]);
    places.byRoom = true;
    yield* search.start(0);
    yield* keep();
    places.byRoom = false;
    places.restore([...base.units]);
  }

  yield* search.start(0);
  yield* keep();
  places.budget = places.work + search.work;
  if (!places.spent && !search.complete(base.score)) yield* apart();
  if (!places.spent && !search.complete(base.score)) yield* again();
  // Where tables can be used again, a part of the work is kept for building by arrival.
  const kept = !search.everyone(base.score) && search.reuses() ? Math.min(ARRIVAL_WORK, search.work / 2) : 0;
  places.budget -= kept;
  // The rounds, until `patience` units have gone by without a better arrangement.
  // What they have done and waited stays: a second call goes on from there.
  let empty = 0;
  let better = places.work;
  let i = 1;
  function* rounds(patience) {
    for (; !places.spent && !search.complete(base.score) && empty < EMPTY_ROUNDS; i++) {
      if (places.work - better >= patience()) break;
      const was = base;
      empty = (yield* search.round(i)) ? 0 : empty + 1;
      yield* places.breathe();
      yield* keep();
      if (base !== was) better = places.work;
    }
  }
  // A build is to follow while someone is out and work was kept for it.
  const toBuild = () => kept > 0 && !search.everyone(best.score);
  yield* rounds(() => (toBuild() ? IDLE_BEFORE_BUILD : IDLE_WORK));
  places.budget += kept;
  if (toBuild() && !places.spent) {
    const at = places.work;
    yield* builtByArrival(search, best.score, offer);
    // The work of the build is not time the rounds have waited.
    better += places.work - at;
    if (!search.everyone(best.score)) yield* rounds(() => IDLE_WORK);
  }
  const found = best;
  let done = places.work;
  if (input.starts !== false && !search.everyone(best.score)) {
    // A small search gets small starts.
    const limit = Math.min(STARTS_WORK, 2 * search.work);
    done = yield* otherStarts(asked, done, limit, () => search.everyone(best.score), offer);
  }
  const plan = { ...clone(best.plan), work: done };
  return { plan, alone: best === found ? plan : { ...clone(found.plan), work: done } };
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
