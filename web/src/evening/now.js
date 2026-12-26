// The present minute of an evening in progress: who is at a table, who has left,
// and whose table is not ready because the group before is still at it.
import { toMinutes } from '../core/format.js';
import { modulesOf } from '../tables/shape.js';
import { movesBetween } from './moves.js';
import { interval, standsAt } from './timeline.js';

/** The opening on the scale of the evening; 0, no limit, when it cannot be read. */
export const opening = (sim) => interval({ t: sim.open }, sim)?.from ?? (sim.open ? toMinutes(sim.open) || 0 : 0);

/**
 * Whether service has begun: the opening is past and some group has a table.
 * Until then the room is still being set up, whatever the hour.
 * @param {object[]} records the tables as they were when the question was asked
 */
export const inService = (records, reservations, sim, now) =>
  now != null && now >= opening(sim) && records.some((t) => reservations.some((r) => r.id === t.p));

/**
 * Where a group is at minute `now`. Marked as gone it has left; marked as arrived
 * it is there; never marked it follows the clock.
 * @returns {'gone'|'here'|'due'} due also when the time cannot be read
 */
export function presence(r, sim, now) {
  if (r.left != null) return 'gone';
  if (r.arr != null) return 'here';
  const span = interval(r, sim);
  if (!span || now < span.from) return 'due';
  return now < span.to ? 'here' : 'gone';
}

const overlap = (a, b) => {
  const corners = modulesOf(b);
  return modulesOf(a).some(([x, y]) => corners.some(([u, v]) => Math.abs(x - u) < 80 && Math.abs(y - v) < 80));
};

/** The records that get a module of `t` when it ends. */
export function takers(tables, t, env) {
  const before = tables.filter((u) => standsAt(u, t.e - 1));
  const after = tables.filter((u) => standsAt(u, t.e));
  const own = new Set(modulesOf(t).map(([x, y]) => `${x},${y}`));
  const slid = movesBetween(before, after, [], env).moves.filter((m) => own.has(String(m.from)));
  return after.filter((u) => modulesOf(u).some(([x, y]) => slid.some((m) => m.to[0] === x && m.to[1] === y)));
}

/** The records that stand on the floor of `t` after it ends. */
export const laterOn = (tables, t) => tables.filter((u) => u !== t && (u.e ?? Infinity) > t.e && overlap(t, u));

/**
 * Who is to use the floor of `t` after its end: whether any record stands
 * there later, and the groups of those records still to sit down, by time.
 * @param {boolean} [waiting] a group marked as arrived is one of them: the
 *   group before is known to be at the table still
 * @returns {{used:boolean,next:{id:number,from:number}[]}}
 */
export function after(tables, t, byId, env, sim, waiting = false) {
  const later = laterOn(tables, t);
  const users = [...later, ...takers(tables, t, env)].filter((u) => u.p !== t.p && byId.has(u.p));
  const next = [...new Set(users.map((u) => u.p))]
    .map((id) => byId.get(id))
    .filter((r) => r.left == null && (waiting || r.arr == null))
    .map((r) => ({ id: r.id, from: interval(r, sim)?.from }))
    .filter((u) => u.from !== undefined)
    .sort((a, b) => a.from - b.from || a.id - b.id);
  return { used: users.length > 0 || later.length > 0, next };
}

/**
 * The records of groups that stay past their estimate although their table was
 * to change hands, and the groups that find it not ready.
 * @returns {{handed:Set<object>,cases:{late:number,next:number,minutes:number}[],
 *   waits:Map<number,object>}}
 *   handed: records whose table has a later user; cases: in order of the records;
 *   waits: each group of cases with the first record it waits for
 */
export function overruns(tables, reservations, env, sim) {
  const handed = new Set();
  const cases = [];
  const waits = new Map();
  if (sim.now == null) return { handed, cases, waits };
  const byId = new Map(reservations.map((r) => [r.id, r]));
  for (const t of tables) {
    const r = byId.get(t.p);
    if (!r || r.arr == null || r.left != null || t.e === undefined) continue;
    const span = interval(r, sim);
    // Past the estimate: without the present minute they would be gone by now.
    if (!span || sim.now <= interval(r, { ...sim, now: null }).to) continue;
    const { used, next } = after(tables, t, byId, env, sim, true);
    if (!used) continue;
    handed.add(t);
    for (const { id, from } of next) {
      if (from < span.ready && !waits.has(id)) waits.set(id, t);
      if (from < span.ready && !cases.some((c) => c.late === t.p && c.next === id)) {
        cases.push({ late: t.p, next: id, minutes: span.ready - from });
      }
    }
  }
  return { handed, cases, waits };
}

/**
 * The groups whose table will not be ready because the one before is still there.
 * @param {object[]} tables the records of the evening
 * @returns {{late:number,next:number,minutes:number}[]} by reservation id;
 *   minutes: how long after its time the next group finds the table ready
 */
export function lateTables(tables, reservations, env, sim) {
  return overruns(tables, reservations, env, sim).cases;
}
