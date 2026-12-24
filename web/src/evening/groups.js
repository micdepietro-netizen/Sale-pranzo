// What a group is doing at a minute, and which groups use a table over the
// evening. A table here is the floor under its modules: two records whose
// modules overlap are the same furniture, or take its place.
import { modulesOverlap } from '../tables/geom.js';
import { modulesOf } from '../tables/shape.js';
import { interval, standsAt } from './timeline.js';

export const nameOf = (r) => String(r.n ?? '').trim() || 'Senza nome';

/**
 * What the group of a reservation is doing at minute `at`, `now` being the
 * present minute or null on another day. At the present minute the marks
 * arrived and gone decide; at another one the estimate does, corrected by the
 * marks. A group never marked arrived follows the clock once its time is over.
 * @returns {{status:'booked'|'expected'|'seated'|'late'|'reset'|'gone',
 *   from:number,until:number,ready:number,marked:boolean}|null} until is the
 *   departure, marked or estimated; null when the booked time cannot be read
 */
export function statusOf(r, sim, at, now) {
  const time = interval(r, sim);
  if (!time) return null;
  const { from, to: until, ready } = time;
  const marked = r.arr != null;
  const due = interval({ ...r, left: undefined }, sim).to;
  const say = (status) => ({ status, from, until, ready, marked });
  if (r.left != null && at >= r.left) return say(at < ready ? 'reset' : 'gone');
  if (at < from) return say('booked');
  if (r.left != null) return say('seated');
  if (!marked && now !== null && at === now && at < due) return say('expected');
  if (at < due) return say('seated');
  // Arrived and not gone: still there, as far as the present minute is known.
  if (marked && now !== null && at <= now) return say('late');
  return say(at < ready ? 'reset' : 'gone');
}

// Who holds the table when several groups claim it: a lower number wins.
const rank = (c) =>
  ({ seated: c.marked ? 0 : 2, late: 1, expected: 3, reset: 4 })[c.status] ?? Number.POSITIVE_INFINITY;

const byTime = (a, b) => a.from - b.from || a.id - b.id;

/** The groups with a record on the floor of record `t`, as they are at `at`. */
function claimsOn(t, tables, byId, sim, at, now) {
  const modules = modulesOf(t);
  const claims = new Map();
  for (const u of tables) {
    const r = byId.get(u.p);
    if (!r || claims.has(r.id) || !modulesOverlap(modules, modulesOf(u))) continue;
    const status = statusOf(r, sim, at, now);
    if (!status) continue;
    const people = u.pp ?? +r.p;
    claims.set(r.id, { id: r.id, name: nameOf(r), people, ...status });
  }
  return [...claims.values()];
}

/**
 * Who holds the table of record `t` at minute `at`, and who uses it next.
 * @param {Map<number,object>} byId the reservations
 */
export function useOf(t, tables, byId, sim, at, now) {
  const claims = claimsOn(t, tables, byId, sim, at, now);
  const [holder] = claims
    .filter((c) => rank(c) < Number.POSITIVE_INFINITY)
    .sort((a, b) => rank(a) - rank(b) || b.from - a.from || a.id - b.id);
  // Behind a late group also the one that should be sitting there by now waits.
  const waits = (c) =>
    c.status === 'booked' || c.status === 'expected' || (holder?.status === 'late' && c.status === 'seated');
  const [next] = claims.filter((c) => c !== holder && waits(c)).sort(byTime);
  return {
    holder: holder ?? null,
    next: next ? { id: next.id, name: next.name, people: next.people, at: next.from } : null,
  };
}

/** The records of a group: those standing at `at`, or else the last ones it had. */
export function recordsOf(id, tables, at) {
  const own = tables.filter((t) => t.p === id);
  const standing = own.filter((t) => standsAt(t, at));
  if (standing.length) return standing;
  const last = Math.max(...own.map((t) => t.e ?? Infinity));
  return own.filter((t) => (t.e ?? Infinity) === last);
}
