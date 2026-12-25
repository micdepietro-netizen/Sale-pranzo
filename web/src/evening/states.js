// What the plan shows at a minute of the evening: what each table is doing, and
// how many people sit in each room.
import { toMinutes } from '../core/format.js';
import { ROOMS } from '../plan/rooms.js';
import { geometry } from '../tables/geom.js';
import { roomOfTable } from '../tables/place.js';
import { eveningOf } from './evening.js';
import { minuteOf, peopleAt, recordsOf } from './groups.js';
import { interval } from './timeline.js';

/**
 * @typedef {object} TableState
 * @property {number} i        index of the record in `tables`
 * @property {string} name     its name for the whole evening
 * @property {'seated'|'late'|'expected'|'reset'|'free'} state late: past the
 *   estimated end and not marked gone; expected: due and not marked arrived,
 *   only at the present minute, for EXPECTED_WAIT minutes or while a late group
 *   holds its table
 * @property {boolean} marked   the group in `who` is marked arrived
 * @property {{id:number,name:string,people:number}|null} who the group seated,
 *   late or expected
 * @property {number|null} from  when it sat down, or is due
 * @property {number|null} until when it leaves, or should have left; for a
 *   reset when the table is ready
 * @property {{id:number,name:string,people:number,at:number}|null} next
 */

/**
 * The records on the floor at minute `at`, each with its state: those standing,
 * except that a set-up waits, old records and all, while a group is still at one
 * of its tables.
 * @param {{at:number,now:number|null,moves?:object[],evening?:object}} options
 *   evening: of eveningOf for the same four arguments, to share between calls
 */
export function tableStates(tables, reservations, env, sim, { at, now, moves, evening }) {
  const shared = evening ?? eveningOf(tables, reservations, env, sim);
  const minute = minuteOf(shared, { at, now, moves });
  return minute.records().map((t) => {
    const { holder, next } = minute.use(t);
    const state = holder?.status ?? 'free';
    const here = holder && state !== 'reset';
    return {
      i: tables.indexOf(t),
      name: shared.nameOf(t),
      state,
      who: here ? { id: holder.id, name: holder.name, people: holder.people } : null,
      marked: Boolean(here && holder.marked),
      from: here ? holder.from : null,
      until: state === 'reset' ? holder.ready : (holder?.until ?? null),
      next,
    };
  });
}

/** The people of each room at a table at the minute. */
function peopleByRoom(minute) {
  const { evening, at } = minute;
  const seated = ROOMS.map(() => 0);
  const floor = new Set(minute.records());
  for (const r of evening.reservations) {
    const status = minute.groupStatus(r)?.status;
    if (status !== 'seated' && status !== 'late') continue;
    const own = recordsOf(r.id, evening.own(r.id), at);
    for (const t of own) {
      const room = roomOfTable(t, evening.env.p.merge);
      // A table another group has sat down at since is not counted twice.
      const where = floor.has(t) ? [t] : [...evening.near(t)].filter((u) => floor.has(u));
      if (room >= 0 && where.some((u) => minute.holder(u)?.id === r.id)) seated[room] += peopleAt(t, r, own);
    }
  }
  return seated;
}

/**
 * The people at a table at minute `at`, room by room, out of the seats the
 * tables on the floor then have. A late group still counts, an expected one not.
 * @returns {{room:number,seated:number,seats:number}[]} one for each room
 */
export function seatedByRoom(tables, reservations, env, sim, { at, now, evening }) {
  const minute = minuteOf(evening ?? eveningOf(tables, reservations, env, sim), { at, now });
  const rooms = peopleByRoom(minute).map((seated, room) => ({ room, seated, seats: 0 }));
  for (const g of geometry(minute.records(), env)) {
    if (g.r >= 0) rooms[g.r].seats += g.n;
  }
  return rooms;
}

/**
 * The first and the last minute of the chart: the opening, or the first arrival
 * at a table if that is earlier; the closing time, or when the last group at a
 * table goes away if that is later. Whole minutes, an hour at least and a day at
 * most, whatever duration a reservation says.
 * @param {object} evening of eveningOf
 * @param {{open:string,close:string,reset:number|string}} sim
 * @param {number|null} now the present minute, or null on another day: a group
 *   arrived and not marked gone is still there
 * @returns {{from:number,to:number}}
 */
export function chartSpan({ reservations, own, env }, sim, now) {
  const open = toMinutes(sim.open) || 0;
  const close = toMinutes(sim.close) < open ? toMinutes(sim.close) + 1440 : toMinutes(sim.close) || open;
  const times = reservations
    .filter((r) => own(r.id).some((t) => roomOfTable(t, env.p.merge) >= 0))
    .flatMap((r) => interval(r, { ...sim, now }) ?? []);
  const known = (all) => all.filter(Number.isFinite);
  // On the half hour, as the table every 30 minutes.
  const first = Math.floor(Math.min(open, ...known(times.map((t) => t.from))) / 30) * 30;
  const from = Math.max(0, first < open ? first : open);
  const last = Math.ceil(Math.max(close, ...known(times.map((t) => t.to))));
  return { from, to: Math.min(from + 1440, Math.max(from + 60, last)) };
}

/**
 * The people of each room minute by minute, for the chart: as seatedByRoom,
 * without the seats, which cost most of it.
 * @returns {number[][]} for each of `minutes`, the people of each room
 */
export function seatedOver(tables, reservations, env, sim, { minutes, now, evening }) {
  const shared = evening ?? eveningOf(tables, reservations, env, sim);
  return minutes.map((at) => peopleByRoom(minuteOf(shared, { at, now })));
}
