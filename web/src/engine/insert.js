// One more reservation, while the customer is on the phone: whether the group
// fits at its time without moving anyone, or else which nearest times would do.
// Tried in this order: the free time of a table already there, a new table set
// up before opening, then reshape.
import { hhmm } from '../core/format.js';
import { checkEvening } from '../evening/check.js';
import { interval, moments, standsAt } from '../evening/timeline.js';
import { lexLess } from '../layout/specs.js';
import { roomGroup } from '../plan/rules.js';
import { geometry } from '../tables/geom.js';
import { roomOfTable } from '../tables/place.js';
import { groupOf } from './chains.js';
import { Places } from './place.js';
import { Space } from './space.js';

// The other times offered: minutes apart, minutes from the one asked, how many.
const STEP = 5;
const REACH = 90;
const ANSWERS = 2;

/** A warning that starts with the name of a table: those are compared by record. */
const OF_TABLE = /^([SRQ]\d+|\?): /;
/** A warning without the name of the other table at its end ("verso Q3", "a Q2"). */
const unnamed = (text) => text.replace(/ (?:[SRQ]\d+|\?)$/, '');

// Records with the same key are one table, at different times.
const placeOf = (t) => [t.x, t.y, t.sh, t.k, t.a, t.rot || 0, t.mir ? 1 : 0, t.h, t.in].join();

function byPlace(tables) {
  const places = new Map();
  for (const t of tables) places.set(placeOf(t), [...(places.get(placeOf(t)) ?? []), t]);
  return places;
}

/**
 * Whether checkEvening gives no warning for a list that the evening without the
 * group did not have already. That evening is checked only when it is needed.
 */
function judge(base, others, env, sim, limits) {
  let known = null;
  const textsByPlace = (tables, byTable) => {
    const out = new Map();
    tables.forEach((t, i) => {
      const texts = out.get(placeOf(t)) ?? new Set();
      byTable[i].forEach((m) => texts.add(unnamed(m)));
      out.set(placeOf(t), texts);
    });
    return out;
  };
  return (tables, reservations) => {
    const { warnings, byTable } = checkEvening(tables, reservations, env, sim, limits);
    if (!warnings.length) return true;
    if (!known) {
      const before = checkEvening(base, others, env, sim, limits);
      known = { warnings: new Set(before.warnings), places: textsByPlace(base, before.byTable) };
    }
    return (
      warnings.every((w) => OF_TABLE.test(w) || known.warnings.has(w)) &&
      byTable.every((texts, i) => texts.every((m) => known.places.get(placeOf(tables[i]))?.has(unnamed(m))))
    );
  };
}

/**
 * The fewest chairs that fit at a table while the group would hold it, 0 when it
 * does not stand all that time.
 */
function chairCounter(tables, env) {
  const spans = moments(tables);
  const counted = [];
  return (place, { from, ready }) => {
    let fewest = Infinity;
    spans.forEach((span, k) => {
      if (!(span.from < ready && from < span.to)) return;
      const here = place.find((t) => standsAt(t, Math.max(span.from, from)));
      counted[k] ??= geometry(
        span.idx.map((i) => tables[i]),
        env,
      );
      fewest = Math.min(fewest, here ? counted[k][span.idx.indexOf(tables.indexOf(here))].n : 0);
    });
    return fewest;
  };
}

/** Whether a table has the room, shape and heads the group asks for. */
function suits(t, group, p) {
  const cap = group.cap || (p.comfort === 'comodo' ? 'no' : '');
  return (
    (group.sh === 'A' || t.sh === group.sh) &&
    (!cap || t.h.every((h) => h === +(cap === 'si'))) &&
    (group.room < 0 || roomGroup(roomOfTable(t, p.merge), p) === roomGroup(group.room, p))
  );
}

/**
 * The free time of one table around the group: the groups before and after it,
 * or null when another group holds the table then.
 */
function gapAt(place, group, groups) {
  let before = null;
  let after = null;
  for (const t of place) {
    if (t.p == null) continue;
    const time = groups.get(t.p);
    if (!time) return null;
    if (time.ready <= group.from) {
      if (!before || time.ready > before.ready) before = { record: t, ...time };
    } else if (group.ready <= time.from) {
      if (!after || time.from < after.from) after = { record: t, ...time };
    } else return null;
  }
  return { before, after };
}

/**
 * The list with the group on this table. The records around it give away free
 * time only: each still covers its own group from arrival until ready.
 */
function seatAt(tables, place, { before, after }, group) {
  const start = before ? before.ready : Math.min(...place.map((t) => t.s ?? -Infinity));
  const end = after ? group.ready : Math.max(...place.map((t) => t.e ?? Infinity));
  const out = tables.flatMap((t) => {
    if (!place.includes(t)) return [t];
    const s = t.s ?? -Infinity;
    const e = t.e ?? Infinity;
    if (t === before?.record) return [e > before.ready ? { ...t, e: before.ready } : t];
    if (t === after?.record) return [s < group.ready ? { ...t, s: group.ready } : t];
    if (t.p != null || e <= start || s >= end) return [t];
    // A free record keeps what lies outside the time the group takes.
    return [...(s < start ? [{ ...t, e: start }] : []), ...(e > end ? [{ ...t, s: end }] : [])];
  });
  const record = { ...place[0], h: [...place[0].h], p: group.id };
  delete record.s;
  delete record.e;
  if (Number.isFinite(start)) record.s = start;
  if (Number.isFinite(end)) record.e = end;
  return [...out, record];
}

/**
 * The lists with the group on a table already there, the best first: fewest
 * empty seats, then least time unused next to another group, then position.
 */
function* reused(tables, places, chairs, group, groups, p) {
  if (group.tv > 1) return;
  const found = [];
  for (const place of places.values()) {
    const [t] = place;
    if (!suits(t, group, p)) continue;
    const gap = gapAt(place, group, groups);
    if (!gap) continue;
    const seats = chairs(place, group);
    if (seats < group.p) continue;
    const { before, after } = gap;
    const idle = Math.min(before ? group.from - before.ready : Infinity, after ? after.from - group.ready : Infinity);
    found.push({ score: [seats - group.p, idle, t.y, t.x], place, gap });
  }
  // Equal scores keep the order of the list.
  found.sort((a, b) => lexLess(b.score, a.score) - lexLess(a.score, b.score));
  for (const { place, gap } of found) yield seatAt(tables, place, gap, group);
}

/**
 * The lists with new tables for the group, one for each way of scanning the
 * rooms. They stand the whole evening, so where they go does not depend on the time.
 */
function* added(tables, group, env, stock) {
  for (let order = 0; order < 4; order++) {
    const places = new Places(env, Infinity, tables, stock);
    Array.from(places.seat(group, { lean: 0, order })); // one group: no need to pause
    const [unit] = places.units;
    if (!unit) return;
    yield [...tables, ...unit.tables.map((t) => ({ ...t, p: group.id }))];
  }
}

/** The tables in a Space, for reshape to search in. */
function spaceOf(tables, env) {
  const space = new Space(env, 4);
  tables.forEach((t) => space.add(t));
  return space;
}

/**
 * Whether one more reservation fits. Inputs are not changed.
 * @param {object[]} tables the records of the evening; those of the same reservation are freed first
 * @param {{id:number,n:string,p:number,t:string}} reservation as in input.reservations
 * @param {{reservations:object[],env:object,sim:{open:string,reset:number|string},
 *   limits:{stock:number|null,maxMoves:number|null},reshape?:Function}} input as for planEvening;
 *   reshape(group, tables, {env, sim, limits, space, counter}) returns the new records or null,
 *   and leaves space as it found it: the same one serves every time tried
 * @returns {{tables:object[]|null,times:string[]}} the new records, or null and the nearest times that would work
 */
export function fitGroup(tables, reservation, input) {
  const { sim, limits, reshape } = input;
  const asked = groupOf(reservation, sim);
  if (!asked) return { tables: null, times: [] };

  const others = input.reservations.filter((r) => r.id !== reservation.id);
  const byId = new Map(others.map((r) => [r.id, r]));
  const env = { ...input.env, resById: (id) => byId.get(id) };
  const groups = new Map(others.map((r) => [r.id, interval(r, sim)]));
  const freed = tables.map((t) => (t.p === reservation.id ? { ...t, p: null } : t));
  const places = byPlace(freed);
  const chairs = chairCounter(freed, env);
  const accepts = judge(freed, others, env, sim, limits);
  // For new tables, one that only the reservation had goes back to the stock, unless fixed.
  const alone = new Set(
    [...byPlace(tables).values()]
      .filter((place) => place.every((t) => t.p === reservation.id && !t.lock))
      .map((place) => placeOf(place[0])),
  );
  const kept = freed.filter((t) => !alone.has(placeOf(t)));
  const counter = { n: 0 };
  let space = null;

  /** The first list of the ways that passes the checks, for the group as booked in r. */
  function attempt(r, group, anew) {
    byId.set(r.id, r);
    const all = [...others, r];
    const first = (lists) => {
      for (const list of lists) if (accepts(list, all)) return list;
      return null;
    };
    let found = first(reused(freed, places, chairs, group, groups, env.p));
    if (!found && anew) found = first(added(kept, group, env, limits.stock));
    if (!found && reshape) {
      space ??= spaceOf(freed, env);
      const list = reshape(group, freed, { env, sim, limits, space, counter });
      found = first(list ? [list] : []);
    }
    return found;
  }

  const found = attempt(reservation, asked, true);
  if (found) return { tables: found, times: [] };
  const [booked, open] = [reservation.t, sim.open].map((t) => interval({ t }, sim).from);
  const times = [];
  for (let d = STEP; d <= REACH && times.length < ANSWERS; d += STEP) {
    // The later of two equally near times first.
    for (const at of [booked + d, booked - d]) {
      if (at < open || times.length === ANSWERS) continue;
      const r = { ...reservation, t: hhmm(at) };
      // New tables are not tried again: they would go to the same places.
      if (attempt(r, groupOf(r, sim), false)) times.push(r.t);
    }
  }
  return { tables: null, times };
}
