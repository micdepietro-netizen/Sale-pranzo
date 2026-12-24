// Planning again with tables already in the room: keeping the table of everyone
// who has one (updateEvening), or from nothing but never worse (redoEvening).
import { clone } from '../core/clone.js';
import { opening, presence } from '../evening/now.js';
import { placeKey } from '../tables/shape.js';
import { throughDone } from './done.js';
import { fit } from './insert.js';
import { planEvening } from './plan.js';
import { DEFAULT_WORK } from './search.js';
import { OUT_TRIED, changeTables } from './swap.js';
import { eveningOf, outside } from './verdict.js';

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
 * @param {object} input as for planEvening; work is the most of the search for a change
 * @returns {Generator<object|null,object>} a plan with no group moved, and
 *   `proposal`: null, or a second plan that seats more with `changes`, the groups
 *   that had a table in input.tables and have another one, as {id, from: records,
 *   to: records}. The page asks before applying it. `redo: true` when someone is
 *   still out and redoEvening may do better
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
  const answer = () => ({ ...evening.plan(tables).plan, ...(wall.length && { wall: [...wall] }), proposal: null, work });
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
    const changes = changesOf(tables, changed.tables, evening.reservations.filter((r) => had.has(r.id)));
    proposal = { ...plan, ...(still.length && { wall: still }), changes };
  }
  const out = (proposal ?? kept).missing.some((m) => m.why === 'room');
  const redo = out && replannable(input.tables, evening, now);
  return clone({ ...kept, proposal, work, ...(redo && { redo }) });
}

/**
 * "Rifai da zero": planEvening, with the present tables as the first accepted
 * plan. A plan wins only when it seats every group that had a table, adds no
 * warning and is better: more people, then fewer moves, fewer divided groups,
 * fewer empty seats. Fixed tables and groups at their table are not touched.
 * The ceilings: planEvening once, once more when nothing has won (those that had
 * a table, the others entering after), and one fit for each group a candidate
 * lost, at most OUT_TRIED of them (swap.js).
 * @param {object} input as for planEvening
 * @returns {Generator<object|null,object>} the present plan first, then each better one
 */
export function* redoEvening(input) {
  return yield* throughDone(input, redo);
}

function* redo(input) {
  const evening = eveningOf(input);
  const had = new Set(input.tables.map((t) => t.p));
  let best = evening.plan(input.tables.map(clone)).plan;
  yield clone(best);
  let work = 0;

  /** Takes the candidate when it keeps everyone and is better. */
  function* offer(candidate) {
    let tables = candidate.tables;
    let wall = candidate.wall ?? [];
    const lost = candidate.missing.filter((m) => had.has(m.id));
    if (lost.length > OUT_TRIED) return;
    for (const { id } of lost) {
      const got = fit(tables, evening.byId.get(id), { ...input, tables }, { times: false, layouts: evening.layouts });
      work += got.work;
      yield null;
      if (!got.tables) return;
      tables = got.tables;
      if (got.wall) wall = [...wall, id];
    }
    const found = evening.plan(tables);
    if (!found.clean || !evening.better(found.plan, best)) return;
    best = { ...found.plan, ...(wall.length && { wall }) };
    yield clone({ ...best, work });
  }

  /** Runs planEvening, passing its pauses on; returns its last plan. */
  function* planned(reservations, onPlan) {
    const run = planEvening({ ...input, reservations });
    for (;;) {
      const { value, done } = run.next();
      if (done) {
        work += value.work;
        return value;
      }
      if (value && onPlan) yield* onPlan(value);
      else yield null;
    }
  }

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

  const present = best;
  yield* offer(yield* planned(input.reservations, offer));
  // Planned with the others, a group that had a table can lose it: when nothing
  // has won, once more for those alone, then the others as they would enter.
  if (best !== present) return clone({ ...best, work });
  const first = yield* planned(input.reservations.filter((r) => had.has(r.id)));
  const run = yield* enterAll(first.tables);
  if (first.missing.length <= OUT_TRIED) {
    const { plan } = evening.plan(run.tables);
    const wall = [...(first.wall ?? []), ...run.wall];
    yield* offer({ ...plan, ...(wall.length && { wall }) });
  }
  return clone({ ...best, work });
}
