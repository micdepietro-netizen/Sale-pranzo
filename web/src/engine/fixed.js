// The free time of the fixed tables. "Fixed" means that a table does not move,
// not that it is reserved: it is offered to other groups before, between and
// after its own. Records on the same place with the same shape are one table.
import { clone } from '../core/clone.js';
import { checkEvening } from '../evening/check.js';
import { interval, moments } from '../evening/timeline.js';
import { split } from '../layout/specs.js';
import { geometry } from '../tables/geom.js';
import { roomOfTable } from '../tables/place.js';
import { single, suits } from './unit.js';

/**
 * @typedef {{from:number,ready:number}} Span
 * @typedef {object} Place a fixed table that can take other groups
 * @property {object} table      as one of its records, without group, times and lock
 * @property {number} seats      the chairs that really fit
 * @property {number[][]} stands when it is set up, as [from, to]
 * @property {{i:number,own:Span|null}[]} records its records by index in the fixed ones, each with
 *   the time of its own group
 */

const placeKey = (t) => JSON.stringify([t.x, t.y, t.sh, t.k, t.a, t.rot || 0, t.mir ? 1 : 0, t.h, t.in]);

const start = (record) => record.s ?? -Infinity;
const end = (record) => record.e ?? Infinity;

/** The overlapping or touching stretches of the records, joined. */
function joined(records) {
  const out = [];
  for (const r of [...records].sort((a, b) => start(a) - start(b))) {
    if (!(start(r) < end(r))) continue;
    const last = out.at(-1);
    if (last && start(r) <= last[1]) last[1] = Math.max(last[1], end(r));
    else out.push([start(r), end(r)]);
  }
  return out;
}

/** When the group of a record holds it: all the time it stands if its time is unknown. */
function ownSpan(record, byId, sim) {
  if (record.p == null) return null;
  const reservation = byId.get(record.p);
  return (reservation && interval(reservation, sim)) || { from: start(record), ready: end(record) };
}

/**
 * The fixed tables that can take other groups. A table with something wrong even
 * with nobody at it cannot: whoever sat there would have that warning.
 * @returns {Place[]} in the order of their first records
 */
export function freePlaces(fixed, reservations, env, sim) {
  const byId = new Map(reservations.map((r) => [r.id, r]));
  const empty = fixed.map((t) => ({ ...t, p: null }));
  const { byTable } = checkEvening(empty, reservations, env, sim, { stock: null, maxMoves: null });
  const seats = fixed.map(() => Infinity);
  for (const { idx } of moments(fixed)) {
    geometry(
      idx.map((i) => fixed[i]),
      env,
    ).forEach((g, k) => (seats[idx[k]] = Math.min(seats[idx[k]], g.n)));
  }
  const same = new Map();
  fixed.forEach((t, i) => {
    const key = placeKey(t);
    if (!same.has(key)) same.set(key, []);
    same.get(key).push(i);
  });
  return [...same.values()]
    .filter((ids) => ids.every((i) => !byTable[i].length))
    .map((ids) => {
      const table = clone(fixed[ids[0]]);
      for (const field of ['p', 's', 'e', 'lock']) delete table[field];
      return {
        table,
        seats: Math.min(...ids.map((i) => seats[i])),
        stands: joined(ids.map((i) => fixed[i])),
        records: ids.map((i) => ({ i, own: ownSpan(fixed[i], byId, sim) })),
      };
    });
}

/** Whether the table stands for the whole time of the group and nobody else holds it then. */
function isFree(place, units, group) {
  if (!place.stands.some(([from, to]) => from <= group.from && group.ready <= to)) return false;
  const guests = units.filter((u) => u.places?.includes(place)).map((u) => u.chain.groups[0]);
  return [...place.records.map((r) => r.own), ...guests].every(
    (o) => !o || o.ready <= group.from || group.ready <= o.from,
  );
}

/**
 * Seats a group on fixed tables that are free in its time, as many as it asks
 * for, in the first of the room groups that has them: each part of the group on
 * the smallest that takes it.
 * @param {Place[]} places
 * @param {object[]} units those already placed
 * @param {number[][]} roomGroups the rooms the group may go to, the best first
 * @returns {(import('./unit.js').Unit & {places:Place[]})|null}
 */
export function onFixed(places, units, group, roomGroups, p) {
  const chain = single(group);
  const fit = places
    .filter((x) => suits(x.table, chain, p) && isFree(x, units, group))
    .sort((a, b) => a.seats - b.seats);
  for (const rooms of roomGroups) {
    const left = fit.filter((x) => rooms.includes(roomOfTable(x.table, p.merge)));
    const got = [];
    for (const part of split(group.p, group.tv)) {
      const i = left.findIndex((x) => x.seats >= part);
      if (i < 0) break;
      got.push(...left.splice(i, 1));
    }
    if (got.length === group.tv) return { chain, tables: got.map((x) => x.table), places: got };
  }
  return null;
}

/**
 * Puts the record of a guest among those of its table: the records it meets are
 * tightened to make room, the free ones and the free time of the others.
 * @returns {object} the new record, which reaches the records around it
 */
function insert(list, table, group) {
  const met = list
    .filter(({ record }) => start(record) < group.ready && group.from < end(record))
    .sort((a, b) => start(a.record) - start(b.record));
  let s = start(met[0].record);
  let e = Math.max(...met.map(({ record }) => end(record)));
  for (const { record, own } of met) {
    if (own ? own.ready <= group.from : start(record) < group.from) {
      record.e = s = own ? Math.min(end(record), own.ready) : group.from;
    } else {
      // A free record that ends before the guest leaves never stands: it bounds nothing.
      record.s = Math.min(end(record), Math.max(start(record), group.ready));
      if (start(record) < end(record)) e = Math.min(e, start(record));
    }
  }
  const record = { ...table, h: [...table.h], p: group.id, ...(s > -Infinity && { s }), ...(e < Infinity && { e }) };
  list.push({ record, own: group });
  return record;
}

/**
 * The records of the fixed tables with the guests of the units among them.
 * @returns {{fixed:object[],guests:Map<object,object[]>}} copies of the fixed
 *   records, only s and e changed, and the new records of each unit on them
 */
export function tile(fixed, units) {
  const copies = fixed.map(clone);
  const guests = new Map();
  const lists = new Map();
  const seatings = units.flatMap((unit) => (unit.places ?? []).map((place, k) => ({ unit, place, k })));
  const from = ({ unit }) => unit.chain.groups[0].from;
  for (const { unit, place, k } of seatings.sort((a, b) => from(a) - from(b))) {
    if (!lists.has(place))
      lists.set(
        place,
        place.records.map(({ i, own }) => ({ record: copies[i], own })),
      );
    if (!guests.has(unit)) guests.set(unit, []);
    guests.get(unit)[k] = insert(lists.get(place), place.table, unit.chain.groups[0]);
  }
  return { fixed: copies, guests };
}
