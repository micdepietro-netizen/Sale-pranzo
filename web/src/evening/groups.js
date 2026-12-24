// What a group is doing at a minute, and which groups use a table over the
// evening. A table here is the floor under its modules: two records whose
// modules overlap are the same furniture, or take its place.
import { modulesOf } from '../tables/shape.js';
import { floorOf } from './floor.js';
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
  // Arrived, not gone and late by now: the table is held until marked gone.
  if (marked && now !== null && due <= now) return say('late');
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
 * How many of a group sit at record `t`, one of its records `own`. The people
 * are those of the reservation: the counts of the records say how they are
 * divided only while they add up to them, else each gets an even share.
 */
export function peopleAt(t, r, own) {
  if (own.length === 1) return +r.p;
  if (t.pp != null && own.reduce((sum, u) => sum + (u.pp ?? NaN), 0) === +r.p) return t.pp;
  if (t.pp != null && !own.includes(t)) return t.pp;
  const k = own.indexOf(t);
  return k < 0 ? +r.p : Math.floor(+r.p / own.length) + (k < +r.p % own.length ? 1 : 0);
}

// Who holds the table when several groups claim it: a lower number wins.
const rank = (c) =>
  ({ seated: c.marked ? 0 : 2, late: 1, expected: 3, reset: 4 })[c.status] ?? Number.POSITIVE_INFINITY;

const byTime = (a, b) => a.from - b.from || a.id - b.id;

/** The groups with a record on the floor of the records `floor`, as they are at the minute. */
function claimsOn(floor, minute) {
  const { evening, status } = minute;
  const claims = new Map();
  for (const t of floor) {
    for (const u of evening.near(t)) {
      // A table standing on this one at the same time is another table.
      if (u !== t && standsAt(u, minute.at) && standsAt(t, minute.at)) continue;
      const r = evening.byId.get(u.p);
      if (!r || claims.has(r.id) || !status(r)) continue;
      claims.set(r.id, { id: r.id, r, u, gone: r.left != null, ...status(r) });
    }
  }
  return [...claims.values()];
}

/** The records that receive, move after move, the modules of record `t`. */
function receivers(t, { evening, moves }) {
  const found = [t];
  for (const old of found) {
    if (old.e === undefined) continue;
    const floor = new Set(modulesOf(old).map(([x, y]) => String([x, y])));
    for (const m of moves ? moves.filter((x) => x.at === old.e) : evening.movesAt(old.e)) {
      if (!floor.has(String(m.from))) continue;
      const to = evening.tables.find(
        (u) => standsAt(u, old.e) && modulesOf(u).some(([x, y]) => String([x, y]) === String(m.to)),
      );
      if (to && !found.includes(to)) found.push(to);
    }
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

const nobody = new Set();

/** The claim that holds the table of record `t`; `waiting` never holds one. */
function holding(t, minute, waiting) {
  return (
    claimsOn([t], minute)
      .filter((c) => !waiting.has(c.id) && rank(c) < Number.POSITIVE_INFINITY)
      .sort((a, b) => rank(a) - rank(b) || b.from - a.from || a.id - b.id)[0] ?? null
  );
}

/** A claim as it is told: who, how many, and the rest of what the group is doing. */
function told({ r, u, ...claim }, { evening, at }) {
  return { ...claim, name: nameOf(r), people: peopleAt(u, r, recordsOf(r.id, evening.own(r.id), at)) };
}

/** Who uses the table of record `t` after its holder. */
function following(t, minute, holder, waiting) {
  // A table to be carried away with a group still at it is followed to where it goes.
  const carried = holder?.status === 'late' || (holder?.status === 'seated' && (t.e ?? Infinity) <= minute.at);
  const claims = claimsOn(carried ? receivers(t, minute) : [t], minute);
  // Behind a late group also the one that should be sitting there by now waits.
  const waits = (c) =>
    c.status === 'booked' ||
    c.status === 'expected' ||
    (waiting.has(c.id) && c.status === 'seated') ||
    heldOut(c, holder, minute) ||
    (holder?.status === 'late' && c.status === 'seated');
  const [first] = claims.filter((c) => c.id !== holder?.id && waits(c)).sort(byTime);
  if (!first) return null;
  const { id, name, people, from } = told(first, minute);
  return { id, name, people, at: from };
}

/**
 * One minute of an evening, everything worked out at most once. `now` is the
 * present minute or null on another day; moves, those of checkEvening, stand in
 * for the ones paired here to follow a table that is taken apart.
 * @param {object} evening of eveningOf
 */
export function minuteOf(evening, { at, now, moves }) {
  const statuses = new Map();
  let floor;
  const status = (r) => {
    if (!statuses.has(r)) statuses.set(r, statusOf(r, evening.sim, at, now));
    return statuses.get(r);
  };
  const minute = { evening, at, now, moves, status };
  // Before the floor is known nobody is taken to be waiting for it.
  const holderOf = (t) => holding(t, minute, nobody);
  const onFloor = () => (floor ??= floorOf({ ...minute, holderOf }));
  const holders = new Map();
  /** The claim that holds the table of record `t`. */
  const holder = (t) => {
    if (!holders.has(t)) holders.set(t, holding(t, minute, onFloor().waiting));
    return holders.get(t);
  };
  /** Who holds the table of record `t`, and who uses it next. */
  const use = (t) => {
    const held = holder(t);
    return { holder: held && told(held, minute), next: following(t, minute, held, onFloor().waiting) };
  };
  let late;
  /** statusOf, knowing that a group whose table is not free for it is expected. */
  const groupStatus = (r) => {
    const own = status(r);
    if (!own) return null;
    const expected = { ...own, status: 'expected' };
    if (onFloor().waiting.has(r.id)) {
      return own.status === 'seated' || own.status === 'late' ? expected : own;
    }
    late ??= evening.reservations.some((q) => status(q)?.status === 'late');
    if (!late || at !== now || own.marked) return own;
    const c = { ...own, id: r.id, gone: r.left != null };
    const out = recordsOf(r.id, evening.own(r.id), at).some((t) => {
      const held = holder(t);
      return held?.id !== r.id && heldOut(c, held, minute);
    });
    return out ? expected : own;
  };
  return {
    ...minute,
    holder,
    use,
    groupStatus,
    /** The records on the floor, in the order of the tables. */
    records: () => onFloor().records,
  };
}
