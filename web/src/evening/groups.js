// What a group is doing at a minute, and which groups use a table over the
// evening. A table here is the floor under its modules: two records whose
// modules overlap are the same furniture, or take its place.
import { modulesOverlap } from '../tables/geom.js';
import { modulesOf } from '../tables/shape.js';
import { interval, standsAt } from './timeline.js';

/** Minutes a due group not marked arrived is waited for, before the clock decides. */
export const EXPECTED_WAIT = 15;

export const nameOf = (r) => String(r.n ?? '').trim() || 'Senza nome';

/**
 * What the reservation alone says of its group at minute `at`, `now` being the
 * present minute or null on another day. The marks arrived and gone count; where
 * they say nothing the estimate does.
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
  // Marked gone before its time without ever arriving: nothing to tidy up.
  const noShow = !marked && r.left != null && r.left <= from;
  if (r.left != null && at >= r.left) return say(!noShow && at < ready ? 'reset' : 'gone');
  if (at < from) return say('booked');
  if (r.left != null) return say('seated');
  const waited = !marked && now !== null && at === now && at < Math.min(due, from + EXPECTED_WAIT);
  if (waited) return say('expected');
  if (at < due) return say('seated');
  // Arrived and not gone: the table is held until marked gone.
  if (marked && now !== null) return say('late');
  return say(at < ready ? 'reset' : 'gone');
}

/** The records of a group: those standing at `at`, or else the last ones it had. */
export function recordsOf(id, tables, at) {
  const own = tables.filter((t) => t.p === id);
  const standing = own.filter((t) => standsAt(t, at));
  if (standing.length) return standing;
  const past = own.filter((t) => (t.e ?? Infinity) <= at);
  const list = past.length ? past : own;
  const last = Math.max(...list.map((t) => t.e ?? Infinity));
  return list.filter((t) => (t.e ?? Infinity) === last);
}

/**
 * How many of a group sit at record `t`, one of its records `own`: the count
 * of the record, or else an even share.
 */
export function peopleAt(t, r, own) {
  if (t.pp != null) return t.pp;
  const k = own.indexOf(t);
  return k < 0 ? +r.p : Math.floor(+r.p / own.length) + (k < +r.p % own.length ? 1 : 0);
}

// Who holds the table when several groups claim it: a lower number wins.
const rank = (c) =>
  ({ seated: c.marked ? 0 : 2, late: 1, expected: 3, reset: 4 })[c.status] ?? Number.POSITIVE_INFINITY;

const byTime = (a, b) => a.from - b.from || a.id - b.id;

/** The groups with a record on the floor of the records `floor`, as they are at the minute. */
function claimsOn(floor, { tables, byId, sim, at, now }) {
  const modules = floor.flatMap(modulesOf);
  const claims = new Map();
  for (const u of tables) {
    const r = byId.get(u.p);
    if (!r || claims.has(r.id) || !modulesOverlap(modules, modulesOf(u))) continue;
    const status = statusOf(r, sim, at, now);
    if (!status) continue;
    const people = peopleAt(u, r, recordsOf(r.id, tables, at));
    claims.set(r.id, { id: r.id, name: nameOf(r), people, gone: r.left != null, ...status });
  }
  return [...claims.values()];
}

/** The records that receive, move after move, the modules of record `t`. */
function receivers(t, { tables, moves }) {
  const floor = new Set(modulesOf(t).map(([x, y]) => String([x, y])));
  const found = [];
  for (const m of [...moves].sort((a, b) => a.at - b.at)) {
    if (m.at <= (t.s ?? -Infinity) || !floor.has(String(m.from))) continue;
    const to = tables.find((u) => standsAt(u, m.at) && modulesOf(u).some(([x, y]) => String([x, y]) === String(m.to)));
    if (!to) continue;
    found.push(to);
    modulesOf(to).forEach(([x, y]) => floor.add(String([x, y])));
  }
  return found;
}

/**
 * A group not marked arrived cannot have sat down where a late one, due before
 * it, still is: at the present minute it stays expected.
 */
function heldOut(c, holder, { at, now }) {
  const waiting = holder?.status === 'late' && c !== holder && at === now;
  return waiting && !c.marked && !c.gone && at >= c.from && c.from >= holder.from;
}

/**
 * Who holds the table of record `t` at the minute, and who uses it next.
 * @param {{tables:object[],byId:Map<number,object>,sim:object,at:number,
 *   now:number|null,moves?:{at:number,from:number[],to:number[]}[]}} context
 *   byId the reservations; with moves, next follows the modules of a table that
 *   is taken apart while a group is at it
 */
export function useOf(t, context) {
  const held = (claims) =>
    claims
      .filter((c) => rank(c) < Number.POSITIVE_INFINITY)
      .sort((a, b) => rank(a) - rank(b) || b.from - a.from || a.id - b.id)[0];
  let claims = claimsOn([t], context);
  const holder = held(claims) ?? null;
  const occupied = holder?.status === 'late' || holder?.status === 'seated';
  if (occupied && context.moves) claims = claimsOn([t, ...receivers(t, context)], context);
  // Behind a late group also the one that should be sitting there by now waits.
  const waits = (c) =>
    c.status === 'booked' ||
    c.status === 'expected' ||
    heldOut(c, holder, context) ||
    (holder?.status === 'late' && c.status === 'seated');
  const [next] = claims.filter((c) => c.id !== holder?.id && waits(c)).sort(byTime);
  return {
    holder,
    next: next ? { id: next.id, name: next.name, people: next.people, at: next.from } : null,
  };
}

/** statusOf, knowing that a group whose table is still taken by a late one is expected. */
export function groupStatus(r, context) {
  const { tables, sim, at, now } = context;
  const own = statusOf(r, sim, at, now);
  if (!own) return null;
  const c = { ...own, id: r.id, gone: r.left != null };
  const out = recordsOf(r.id, tables, at).some((t) => {
    const { holder } = useOf(t, context);
    return holder?.id !== r.id && heldOut(c, holder, context);
  });
  return out ? { ...own, status: 'expected' } : own;
}

/**
 * The records on the floor at the minute: those standing, and those a group is
 * still at although they were due to be carried away and nothing stands there.
 */
export function floorAt(context) {
  const { tables, byId, at } = context;
  const standing = tables.filter((t) => standsAt(t, at));
  const left = [...byId.values()].flatMap((r) => {
    const status = groupStatus(r, context)?.status;
    if (status !== 'seated' && status !== 'late') return [];
    return recordsOf(r.id, tables, at).filter(
      (t) =>
        (t.e ?? Infinity) <= at &&
        !standing.some((u) => modulesOverlap(modulesOf(t), modulesOf(u))) &&
        useOf(t, context).holder?.id === r.id,
    );
  });
  return tables.filter((t) => standing.includes(t) || left.includes(t));
}
