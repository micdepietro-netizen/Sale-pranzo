// The plan of an evening in progress. Before service (evening/now.js) the groups
// at a table are fixed for the run; during service the tables in the room stay,
// and the groups still to come are seated one at a time, as fitGroup does.
import { clone } from '../core/clone.js';
import { inService, presence } from '../evening/now.js';
import { modulesOf, placeKey } from '../tables/shape.js';
import { plain } from '../tables/sides.js';
import { fit } from './insert.js';
import { eveningOf, outside } from './verdict.js';

/** 'here' for a group at a table of this list, 'gone' when it has left, else 'due'; undefined for no group. */
function stateOf(tables, { byId, sim }, now) {
  const seated = new Set(tables.map((t) => t.p));
  return (p) => {
    const r = byId.get(p);
    if (!r) return undefined;
    const at = presence(r, sim, now);
    return at === 'here' && !seated.has(p) ? 'due' : at;
  };
}

const overlap = (a, b) => {
  const corners = modulesOf(b);
  return modulesOf(a).some(([x, y]) => corners.some(([u, v]) => Math.abs(x - u) < 80 && Math.abs(y - v) < 80));
};

const start = (t) => t.s ?? -Infinity;
const end = (t) => t.e ?? Infinity;

/**
 * The room as it is at `now`: what happened stays, the changes planned for later
 * are given up, and the tables of the groups still to come are free. Fixed
 * records stay as they are, and a group at its table keeps it.
 */
function present(tables, state, now) {
  const stays = (t) => t.lock || state(t.p) === 'here' || state(t.p) === 'gone';
  const here = tables.filter((t) => state(t.p) === 'here');
  const kept = tables.filter(
    (t) =>
      stays(t) ||
      // What was to follow a group still at its table never happens.
      (!here.some((h) => start(t) >= end(h) && overlap(h, t)) && (start(t) <= now || end(t) <= now)),
  );
  return kept.map((t) => {
    const holds = state(t.p) === 'here';
    if (t.lock || (!holds && end(t) <= now)) return t;
    const out = state(t.p) === 'due' ? { ...plain(t), p: null } : { ...t };
    const next = Math.min(...kept.filter((u) => u !== t && start(u) > start(t) && overlap(t, u)).map(start));
    delete out.e;
    if (Number.isFinite(next)) out.e = next;
    return out;
  });
}

/** Seats the groups of the list on these tables, in this order; then the wall for those left. */
function* seat(tables, list, own, input, layouts) {
  let out = tables;
  let work = 0;
  const wall = [];
  for (const ways of ['plain', 'wall']) {
    for (const { r } of list) {
      if (out.some((t) => t.p === r.id)) continue;
      const how = { own: own.get(r.id) ?? [], held: input.held ?? input.tables, times: false, ways, layouts };
      const got = fit(out, r, { ...input, tables: out }, how);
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

/** planEvening during service; yields as it does. */
function* serving(input) {
  const evening = eveningOf(input);
  const state = stateOf(input.tables, evening, input.now);
  const base = present(input.tables, state, input.now);
  const list = outside(evening, base);
  const own = new Map(
    list.map(({ r }) => [r.id, [...new Set(input.tables.filter((t) => t.p === r.id).map(placeKey))]]),
  );
  // By arrival, then the largest first: each order can seat someone the other cannot.
  const orders = [
    list,
    [...list].sort((a, b) => b.group.p - a.group.p || a.group.from - b.group.from || a.r.id - b.r.id),
  ];
  let best = null;
  let work = 0;
  for (const order of orders) {
    const run = yield* seat(base, order, own, input, evening.layouts);
    work += run.work;
    const found = evening.plan(run.tables);
    if (found.clean && (!best || evening.better(found.plan, best))) {
      best = { ...found.plan, ...(run.wall.length && { wall: run.wall }) };
      yield clone({ ...best, work });
    }
    if (best && !best.missing.length) break;
  }
  // Nothing clean: the room as it is.
  best ??= evening.plan(input.tables).plan;
  return clone({ ...best, work });
}

/** planEvening before service, with the groups at a table fixed for the run. */
function* waiting(input, planned) {
  const evening = eveningOf(input);
  const state = stateOf(input.tables, evening, input.now);
  const reservations = evening.reservations.filter((r) => !evening.gone(r));
  const tables = input.tables.map((t) => (state(t.p) === 'here' && !t.lock ? { ...t, lock: true, lent: true } : t));
  const run = planned({ ...input, now: null, sim: evening.sim, reservations, tables });
  const unlent = (plan) => {
    if (!plan) return plan;
    for (const t of plan.tables) {
      if (t.lent) delete t.lock;
      delete t.lent;
    }
    return plan;
  };
  for (;;) {
    const { value, done } = run.next();
    if (done) return unlent(value);
    // What the run goes on from is its own: the lock is taken off a copy.
    yield unlent(value && clone(value));
  }
}

/** planEvening with a present minute. */
export function fromNow(input, planned) {
  const { held = input.tables, reservations, sim, now } = input;
  return inService(held, reservations, sim, now) ? serving(input) : waiting(input, planned);
}
