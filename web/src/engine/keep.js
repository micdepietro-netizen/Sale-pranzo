// Planning again with tables already in the room: keeping the table of everyone
// who has one (updateEvening), or from nothing but never worse (redoEvening).
import { clone } from '../core/clone.js';
import { opening, presence } from '../evening/now.js';
import { placeKey } from '../tables/shape.js';
import { throughDone } from './done.js';
import { fit } from './insert.js';
import { planEvening } from './plan.js';
import { DEFAULT_WORK } from './search.js';
import { eveningOf, outside } from './verdict.js';

// The ceilings of the search for a change: groups still out it is made for,
// single moves and pairs tried for each, and changes tried in all.
export const OUT_TRIED = 4;
export const SINGLES = 6;
export const PAIRS = 6;
export const CHANGES = 12;

/** Seats each group of the list that can, without moving anyone, then by the wall. */
function* enter(tables, list, input, layouts) {
  let out = tables;
  let work = 0;
  const wall = [];
  for (const ways of ['plain', 'wall']) {
    for (const { r } of list) {
      if (out.some((t) => t.p === r.id)) continue;
      const got = fit(out, r, { ...input, tables: out }, { times: false, ways, layouts });
      work += got.work;
      if (got.tables) {
        out = got.tables;
        if (got.wall) wall.push(r.id);
      }
      yield null;
    }
  }
  return { tables: out, work, wall };
}

/** The list without the group: its tables go back to storage, or stay free when they cannot. */
function without(tables, id, carried) {
  const shared = new Set(tables.filter((t) => t.p !== id).map(placeKey));
  return tables.flatMap((t) => {
    if (t.p !== id) return [t];
    return carried && !shared.has(placeKey(t)) ? [] : [{ ...t, p: null }];
  });
}

/** The groups that may change table for this one: those at a table at the same time, the closest in size first. */
function movable(tables, group, evening, now) {
  const { sim } = evening;
  const locked = new Set(tables.filter((t) => t.lock).map((t) => t.p));
  const seated = new Set(tables.map((t) => t.p));
  return outside(evening, [])
    .filter(({ r, group: g }) => seated.has(r.id) && !locked.has(r.id) && g.from < group.ready && group.from < g.ready)
    .filter(({ r }) => now == null || presence(r, sim, now) === 'due')
    .sort(
      (a, b) =>
        (a.group.p < group.p) - (b.group.p < group.p) ||
        Math.abs(a.group.p - group.p) - Math.abs(b.group.p - group.p) ||
        a.group.from - b.group.from ||
        a.r.id - b.r.id,
    );
}

/** The list with the group in and those displaced seated elsewhere, or null. */
function change(tables, wanted, displaced, input, carried, layouts) {
  let out = displaced.reduce((list, { r }) => without(list, r.id, carried), tables);
  let work = 0;
  for (const { r } of [wanted, ...displaced]) {
    const got = fit(out, r, { ...input, tables: out }, { own: [], times: false, ways: 'plain', layouts });
    work += got.work;
    if (!got.tables) return { tables: null, work };
    out = got.tables;
  }
  return { tables: out, work };
}

/** The sets of one or of two groups to displace, within the ceilings. */
function displacements(list, size) {
  if (size === 1) return list.slice(0, SINGLES).map((a) => [a]);
  const near = list.slice(0, SINGLES);
  return near.flatMap((a, i) => near.slice(i + 1).map((b) => [a, b])).slice(0, PAIRS);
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

/**
 * "Disponi i tavoli" with tables already there. Every group with a table keeps
 * it; the others enter as with fitGroup, by arrival. For those still out it looks
 * for the change that moves the fewest groups, never one at its table or fixed:
 * one displaced group settled elsewhere, then two. It stops at the ceilings
 * above or, once the groups have entered, after input.work.
 * @param {object} input as for planEvening
 * @returns {Generator<object|null,object>} a plan with no group moved, and
 *   `proposal`: null, or a second plan that seats more with `changes`, the groups
 *   that change table as {id, from: records, to: records}. The page asks before
 *   applying it
 */
export function* updateEvening(input) {
  return yield* throughDone(input, update);
}

function* update(input) {
  const evening = eveningOf(input);
  const { sim } = evening;
  const now = input.now ?? null;
  const limit = Number.isFinite(input.work) ? input.work : DEFAULT_WORK;
  const run = yield* enter(input.tables, outside(evening, input.tables), input, evening.layouts);
  let { work } = run;
  const kept = evening.plan(run.tables).plan;
  if (run.wall.length) kept.wall = run.wall;
  yield clone({ ...kept, proposal: null, work });

  // Before the opening a table left alone goes back to storage.
  const carried = now == null || now < opening(sim);
  let tables = run.tables;
  let spent = 0;
  let tried = 0;
  for (const size of [1, 2]) {
    for (const wanted of outside(evening, tables).slice(0, OUT_TRIED)) {
      if (tables.some((t) => t.p === wanted.r.id)) continue;
      for (const displaced of displacements(movable(tables, wanted.group, evening, now), size)) {
        if (tried >= CHANGES || spent >= limit) break;
        tried++;
        const got = change(tables, wanted, displaced, { ...input, sim }, carried, evening.layouts);
        spent += got.work;
        yield null;
        if (got.tables && evening.plan(got.tables).clean) {
          tables = got.tables;
          break;
        }
      }
    }
  }
  work += spent;
  let proposal = null;
  if (tables !== run.tables) {
    const { plan } = evening.plan(tables);
    const wall = run.wall.filter((id) => tables.some((t) => t.p === id));
    delete plan.work;
    proposal = { ...plan, ...(wall.length && { wall }), changes: changesOf(run.tables, tables, evening.reservations) };
  }
  return clone({ ...kept, proposal, work });
}

/**
 * "Rifai da zero": planEvening, with the present tables as the first accepted
 * plan. A plan wins only when it seats every group that had a table, adds no
 * warning and is better: more people, then fewer moves, fewer divided groups,
 * fewer empty seats. Fixed tables and groups at their table are not touched.
 * The ceilings: planEvening once, once more when nothing has won (those that had
 * a table, the others entering after), and one fit for each group a candidate
 * lost, at most OUT_TRIED of them.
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

  const present = best;
  yield* offer(yield* planned(input.reservations, offer));
  // Planned with the others, a group that had a table can lose it: when nothing
  // has won, once more for those alone, then the others as they would enter.
  if (best !== present) return clone({ ...best, work });
  const first = yield* planned(input.reservations.filter((r) => had.has(r.id)));
  const run = yield* enter(first.tables, outside(evening, first.tables), input, evening.layouts);
  work += run.work;
  if (first.missing.length <= OUT_TRIED) {
    const { plan } = evening.plan(run.tables);
    const wall = [...(first.wall ?? []), ...run.wall];
    yield* offer({ ...plan, ...(wall.length && { wall }) });
  }
  return clone({ ...best, work });
}
