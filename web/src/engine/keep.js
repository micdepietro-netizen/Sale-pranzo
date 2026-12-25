// Planning again with tables already in the room: keeping the table of everyone
// who has one (updateEvening), or from nothing but never worse (redoEvening).
import { clone } from '../core/clone.js';
import { opening, presence } from '../evening/now.js';
import { placeKey } from '../tables/shape.js';
import { throughDone } from './done.js';
import { fit } from './insert.js';
import { capacity } from './place.js';
import { planEvening } from './plan.js';
import { DEFAULT_WORK } from './search.js';
import { OUT_TRIED, changeTables, giveWay } from './swap.js';
import { eveningOf, outside } from './verdict.js';

/** The most work of the search of redoEvening. */
export const REDO_WORK = 2000000;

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
 * "Disponi i tavoli" with tables already there. Every group with a table keeps
 * it; the others enter as with fitGroup, by arrival. It yields the plan as soon
 * as it has one, after each group seated, on a table of its own first and then
 * against the wall, and only then looks for a change of tables for those still
 * out (swap.js): the page shows the result and nobody waits for the rest.
 * When someone is still out after that, it also plans from nothing as
 * redoEvening does, unless input.fromNothing is false; that answer is proposed
 * only when it seats more people.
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

function* update(input) {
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
  const kept = answer();

  // Before the opening a table left alone goes back to storage.
  const carried = now == null || now < opening(sim);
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
  if (input.fromNothing !== false && stillOut() && replannable(tables, evening, now)) {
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

function* redo(input) {
  const evening = eveningOf(input);
  const now = input.now ?? null;
  // Before the opening a table left alone goes back to storage.
  const carried = now == null || now < opening(evening.sim);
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
