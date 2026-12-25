// Planning again with tables already in the room: keeping the table of everyone
// who has one (updateEvening), or from nothing but never worse (redoEvening).
import { clone } from '../core/clone.js';
import { inService, presence } from '../evening/now.js';
import { roomOfTable } from '../tables/place.js';
import { modulesOf, placeKey } from '../tables/shape.js';
import { groupOf } from './chains.js';
import { throughDone } from './done.js';
import { fit } from './insert.js';
import { capacity } from './place.js';
import { planEvening } from './plan.js';
import { DEFAULT_WORK } from './search.js';
import { OUT_TRIED, changeTables, giveWay } from './swap.js';
import { eveningOf, outside } from './verdict.js';

/** The most work of the search of redoEvening. */
export const REDO_WORK = 2000000;
/** The most work of the search of one room in updateEvening. */
const ROOM_WORK = 300000;

/** Seats each group of the list that can in this way, without moving anyone; `seated` after each. */
function* enter(tables, list, input, layouts, way, seated) {
  let out = tables;
  let work = 0;
  const wall = [];
  for (const { r } of list) {
    if (out.some((t) => t.p === r.id)) continue;
    const got = fit(out, r, { ...input, tables: out }, { times: false, ways: way, layouts });
    work += got.work;
    if (got.tables) {
      out = got.tables;
      if (got.wall) wall.push(r.id);
      if (seated) yield* seated(out, got.wall ? r.id : null, work);
      else yield null;
    } else yield null;
  }
  return { tables: out, work, wall };
}

const placesOf = (tables, id) => [...new Map(tables.filter((t) => t.p === id).map((t) => [placeKey(t), t])).values()];

/** The groups that had a table and have it elsewhere, with the old and the new one. */
function changesOf(from, to, reservations) {
  return reservations.flatMap((r) => {
    const [was, is] = [placesOf(from, r.id), placesOf(to, r.id)];
    const same = String(was.map(placeKey).sort()) === String(is.map(placeKey).sort());
    return was.length && !same ? [{ id: r.id, from: clone(was), to: clone(is) }] : [];
  });
}

/** Whether planning again could move something: a table that is not fixed nor under its group. */
function replannable(tables, { byId, sim }, now) {
  const held = (t) => t.p != null && now != null && byId.has(t.p) && presence(byId.get(t.p), sim, now) === 'here';
  return !tables.length || tables.some((t) => !t.lock && !held(t));
}

/**
 * Whether no plan can seat one more: for every group out, it and those with a
 * table need at one minute more tables of 80 x 80 than the stock, even at four
 * seats each, the most one has. A group too large for the table it sits at counts
 * for that table.
 */
function noMore(evening, tables, { limits }) {
  if (limits.stock == null) return false;
  const seated = new Set(tables.map((t) => t.p));
  const held = evening.reservations.flatMap((r) => {
    const group = seated.has(r.id) && !evening.gone(r) && groupOf(r, evening.sim);
    if (!group) return [];
    const own = placesOf(tables, r.id).map((t) => modulesOf(t).length);
    return [{ ...group, tables: Math.min(Math.ceil(group.p / 4), ...own) }];
  });
  const needed = (list) =>
    Math.max(
      ...list.map(({ from }) =>
        list.reduce((n, g) => n + (g.from <= from && from < g.ready ? (g.tables ?? Math.ceil(g.p / 4)) : 0), 0),
      ),
    );
  return outside(evening, tables).every(({ group }) => needed([...held, group]) > limits.stock);
}

/**
 * Plans one room again with the tables of the others still, a room at a time,
 * first those asked for by who is out, then by the fewest tables. Everyone who
 * has a table keeps one. Returns the plan that seats the most above `least`,
 * the fewest changes among equals, or a null proposal.
 */
function* oneRoom(evening, tables, input, least) {
  const { sim, env, reservations } = evening;
  let work = 0;
  let proposal = null;
  // During service nothing is planned again.
  if (inService(input.held, reservations, sim, input.now)) return { proposal, work };
  const room = (t) => roomOfTable(t, env.p.merge);
  const had = new Set(tables.map((t) => t.p).filter((p) => p != null));
  const wanted = new Set(outside(evening, tables).map(({ group }) => group.room));
  const count = (r) => tables.filter((t) => room(t) === r).length;
  const rooms = [...new Set(tables.map(room))].sort(
    (a, b) => wanted.has(b) - wanted.has(a) || count(a) - count(b) || a - b,
  );
  for (const r of rooms) {
    // The others are fixed for this run, and marked so that they can be freed.
    const lent = tables.map((t) => (t.lock || room(t) === r ? t : { ...t, lock: true, lent: true }));
    const run = planEvening({ ...input, tables: lent, must: had, work: ROOM_WORK, starts: false });
    let step = run.next();
    for (; !step.done; step = run.next()) yield null;
    work += step.value.work;
    const freed = step.value.tables.map(({ lent: fixed, ...t }) => {
      if (fixed) delete t.lock;
      return t;
    });
    const { plan, clean } = evening.plan(freed);
    delete plan.work;
    if (!clean || plan.people <= least || plan.missing.some((m) => had.has(m.id))) continue;
    const changes = changesOf(tables, freed, reservations);
    if (proposal && (plan.people - proposal.people || proposal.changes.length - changes.length) <= 0) continue;
    const wall = step.value.wall?.filter((id) => freed.some((t) => t.p === id));
    proposal = { ...plan, ...(wall?.length && { wall }), changes };
  }
  return { proposal, work };
}

/**
 * "Disponi i tavoli" with tables already there. Every group with a table keeps
 * it; the others enter as with fitGroup, by arrival. It yields the plan as soon
 * as it has one, after each group seated, on a table of its own first and then
 * against the wall; during service, with someone out, the largest first are
 * tried too. Only then it looks for a change of tables for those still
 * out (swap.js): the page shows the result and nobody waits for the rest.
 * When someone is still out after that, unless input.fromNothing is false, it
 * plans one room at a time again and then, if need be, from nothing as
 * redoEvening does; such an answer is proposed only when it seats more people.
 * @param {object} input as for planEvening; work is the most of the search for a change
 * @returns {Generator<object|null,object>} a plan with no group moved, and
 *   `proposal`: null, or a second plan that seats more with `changes`, the groups
 *   that had a table and have another one, as {id, from: records, to: records}.
 *   The page asks before applying it. `redo: true` when someone is still out and
 *   redoEvening may do better
 */
export function* updateEvening(input) {
  return yield* throughDone(input, update);
}

function* update(given) {
  // Who keeps a table keeps the seats chosen for it (insert.js).
  const input = { ...given, held: given.held ?? given.tables };
  const evening = eveningOf(input);
  const { sim, layouts } = evening;
  const now = input.now ?? null;
  let tables = input.tables;
  let work = 0;
  const wall = [];
  let shown = false;
  const answer = () => ({
    ...evening.plan(tables).plan,
    ...(wall.length && { wall: [...wall] }),
    proposal: null,
    work,
  });
  for (const way of ['plain', 'wall']) {
    const before = work;
    const run = yield* enter(tables, outside(evening, tables), input, layouts, way, function* (out, onWall, spent) {
      tables = out;
      work = before + spent;
      if (onWall !== null) wall.push(onWall);
      shown = true;
      yield clone(answer());
    });
    work = before + run.work;
    if (!shown) {
      shown = true;
      yield clone(answer());
    }
  }
  // Before service a table left alone goes back to storage.
  const carried = !inService(input.held, input.reservations, sim, now);
  // During service each group gets its table alone: by arrival the room may fill
  // up badly, so those arrived and then the largest are tried too. Who sits now
  // and has a table by arrival never loses it that way.
  if (!carried && outside(evening, tables).length) {
    let other = input.tables;
    const atWall = [];
    for (const way of ['plain', 'wall']) {
      const list = outside(evening, other).sort(
        (a, b) => (b.r.arr != null) - (a.r.arr != null) || b.group.p - a.group.p,
      );
      const run = yield* enter(other, list, input, layouts, way);
      work += run.work;
      other = run.tables;
      atWall.push(...run.wall);
    }
    const holds = (list, r) => list.some((t) => t.p === r.id);
    const drops = evening.reservations.some(
      (r) => holds(tables, r) && !holds(other, r) && presence(r, evening.sim, now) === 'here',
    );
    if (!drops && evening.plan(other).plan.people > evening.plan(tables).plan.people) {
      tables = other;
      wall.splice(0, wall.length, ...atWall);
      yield clone(answer());
    }
  }
  const kept = answer();

  const limit = Number.isFinite(input.work) ? input.work : DEFAULT_WORK;
  const changed = yield* changeTables(evening, tables, input, { carried, limit });
  work += changed.work;
  let proposal = null;
  if (changed.tables !== tables) {
    const { plan } = evening.plan(changed.tables);
    const still = wall.filter((id) => changed.tables.some((t) => t.p === id));
    delete plan.work;
    const had = new Set(input.tables.map((t) => t.p));
    const changes = changesOf(
      tables,
      changed.tables,
      evening.reservations.filter((r) => had.has(r.id)),
    );
    proposal = { ...plan, ...(still.length && { wall: still }), changes };
  }
  // A group too large for any table is not one that planning again could seat.
  const most = capacity(evening.env, -1);
  const stillOut = () => (proposal ?? kept).missing.some((m) => m.why === 'room' && +evening.byId.get(m.id).p <= most);
  const seatsMore = () =>
    input.fromNothing !== false && stillOut() && replannable(tables, evening, now) && !noMore(evening, tables, input);
  if (seatsMore()) {
    // First one room at a time, the others still: far fewer groups change table.
    const room = yield* oneRoom(evening, tables, input, (proposal ?? kept).people);
    work += room.work;
    proposal = room.proposal ?? proposal;
  }
  if (seatsMore()) {
    // Its plans stay here: the page would put them on the floor without asking.
    const run = redo({ ...input, tables });
    let step = run.next();
    for (; !step.done; step = run.next()) yield null;
    const { work: spent, ...plan } = step.value;
    work += spent;
    if (plan.people > (proposal ?? kept).people) {
      // Against the plan on the page, where those just seated have a table too.
      proposal = { ...plan, changes: changesOf(tables, plan.tables, evening.reservations) };
    }
  }
  const redoMay = stillOut() && replannable(input.tables, evening, now);
  return clone({ ...kept, proposal, work, ...(redoMay && { redo: true }) });
}

/**
 * "Rifai da zero": the present plan is the first answer. A plan wins only when it
 * seats every group that had a table, adds no warning and is better: more people,
 * then fewer moves, fewer divided groups, fewer empty seats. Fixed tables and
 * groups at their table are not touched. Tried in turn: planEvening once, told
 * who must keep a table; when its last plan leaves some of those out, groups
 * without a table give way to them (swap.js), at most for OUT_TRIED. Then, only
 * if someone is still out for lack of room, the present tables with the others
 * entering.
 * @param {object} input as for planEvening; work is at most REDO_WORK
 * @returns {Generator<object|null,object>} the present plan first, then each better one
 */
export function* redoEvening(input) {
  return yield* throughDone(input, redo);
}

function* redo(given) {
  const input = { ...given, held: given.held ?? given.tables };
  const evening = eveningOf(input);
  const now = input.now ?? null;
  // Before service a table left alone goes back to storage.
  const carried = !inService(input.held, input.reservations, evening.sim, now);
  const had = new Set(input.tables.map((t) => t.p).filter((p) => p != null));
  let best = evening.plan(input.tables.map(clone)).plan;
  yield clone(best);
  let work = 0;

  /** Those without a table seated as they would enter, then by the wall. */
  function* enterAll(tables) {
    let out = tables;
    const wall = [];
    for (const way of ['plain', 'wall']) {
      const run = yield* enter(out, outside(evening, out), input, evening.layouts, way);
      work += run.work;
      out = run.tables;
      wall.push(...run.wall);
    }
    return { tables: out, wall };
  }

  /** Takes these tables when they keep everyone who had one and are better. */
  function* take(tables, wall) {
    const found = evening.plan(tables);
    // missing leaves out those already gone.
    if (found.plan.missing.some((m) => had.has(m.id))) return;
    if (!found.clean || !evening.better(found.plan, best)) return;
    best = { ...found.plan, ...(wall.length && { wall }) };
    yield clone({ ...best, work });
  }

  /** A plan of planEvening: with `repair`, those it lost get a table first. */
  function* offer({ tables, missing, wall = [] }, repair) {
    const lost = missing.filter((m) => had.has(m.id)).map((m) => m.id);
    if (!lost.length) return yield* take(tables, wall);
    if (!repair || lost.length > OUT_TRIED) return;
    const made = yield* giveWay(evening, tables, lost, had, { ...input, sim: evening.sim }, carried);
    work += made.work;
    if (!made.tables) return;
    const run = yield* enterAll(made.tables);
    yield* take(run.tables, [...wall, ...made.wall, ...run.wall]);
  }

  const most = Number.isFinite(input.work) ? Math.min(input.work, REDO_WORK) : REDO_WORK;
  const run = planEvening({ ...input, work: most, must: had });
  for (let step = run.next(); ; step = run.next()) {
    const { value, done } = step;
    if (done) {
      work += value.work;
      yield* offer(value, true);
      if (value.alone) yield* offer(value.alone, true);
      // The present tables with the others entering, only when someone is still out.
      if (best.missing.some((m) => m.why === 'room')) {
        const held = yield* enterAll(input.tables);
        yield* take(held.tables, held.wall);
      }
      return clone({ ...best, work });
    }
    if (value) yield* offer(value, false);
    else yield null;
  }
}
