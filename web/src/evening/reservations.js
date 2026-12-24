// What the list of the reservations says of each one.
import { eveningOf } from './evening.js';
import { minuteOf, recordsOf } from './groups.js';
import { interval } from './timeline.js';

/**
 * @typedef {object} ReservationState
 * @property {number} id
 * @property {'none'|'booked'|'expected'|'seated'|'late'|'gone'} state none:
 *   without a table; booked: not due yet; expected: due and not marked arrived
 * @property {number|null} at    when it arrives or sat down; for gone when it left
 * @property {number|null} until when it leaves, or should have left
 * @property {boolean} marked    marked arrived
 * @property {string[]} tables   names of its tables
 * @property {'time'|'people'|'room'|null} why for none, when the plan says it
 * @property {{id:number,name:string,people:number,at:number}|null} next for a
 *   late group, who uses the same table next
 */

/**
 * The state of each reservation at the present minute, in the order given. On
 * another day (now null) only gone and without a table are told apart.
 * @param {{now:number|null,missing?:{id:number,why:string}[],moves?:object[],
 *   evening?:object}} options missing as in a plan of planEvening, moves and
 *   evening as for tableStates
 * @returns {ReservationState[]}
 */
export function reservationStates(reservations, tables, env, sim, { now, missing = [], moves, evening }) {
  const shared = evening ?? eveningOf(tables, reservations, env, sim);
  const minute = now === null ? null : minuteOf(shared, { at: now, now, moves });
  return reservations.map((r) => {
    const time = interval(r, sim);
    const own = recordsOf(r.id, shared.own(r.id), now ?? -Infinity);
    const row = {
      id: r.id,
      state: 'booked',
      at: time?.from ?? null,
      until: time?.to ?? null,
      marked: r.arr != null,
      tables: [...new Set(own.map((t) => shared.nameOf(t)))],
      why: null,
      next: null,
    };
    const status = minute?.groupStatus(r)?.status;
    const left = r.left != null && (now === null || now >= r.left);
    // Without a table a group never sat down, unless it is marked gone.
    if (!left && !own.length) {
      const why = missing.find((m) => m.id === r.id)?.why ?? (time ? null : 'time');
      return { ...row, state: 'none', why };
    }
    if (left || status === 'gone' || status === 'reset') {
      const at = r.left ?? row.until;
      return { ...row, state: 'gone', at, until: at };
    }
    if (status === 'late') {
      // A record no longer on the floor is seen from those that stand there.
      const floor = minute.records();
      const where = own.flatMap((t) => (floor.includes(t) ? [t] : floor.filter((u) => shared.near(t).has(u))));
      row.next = where.map((t) => minute.use(t).next).find(Boolean) ?? null;
    }
    return { ...row, state: status ?? 'booked' };
  });
}
