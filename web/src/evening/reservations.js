// What the list of the reservations says of each one.
import { recordsOf, statusOf, useOf } from './groups.js';
import { eveningNames } from './names.js';
import { interval } from './timeline.js';

/**
 * @typedef {object} ReservationState
 * @property {number} id
 * @property {'none'|'booked'|'expected'|'seated'|'late'|'gone'} state none:
 *   without a table; booked: not due yet; expected: due and not marked arrived
 * @property {number|null} at    when it arrives or sat down; for gone when it left
 * @property {number|null} until when it leaves, or should have left
 * @property {string[]} tables   names of its tables
 * @property {'time'|'people'|'room'|null} why for none, when the plan says it
 * @property {{id:number,name:string,people:number,at:number}|null} next for a
 *   late group, who uses the same table next
 */

/**
 * The state of each reservation at the present minute, in the order given. On
 * another day (now null) only gone and without a table are told apart.
 * @param {{now:number|null,missing?:{id:number,why:string}[]}} options missing
 *   as in a plan of planEvening
 * @returns {ReservationState[]}
 */
export function reservationStates(reservations, tables, env, sim, { now, missing = [] }) {
  const names = eveningNames(tables, env);
  const byId = new Map(reservations.map((r) => [r.id, r]));
  return reservations.map((r) => {
    const time = interval(r, sim);
    const own = recordsOf(r.id, tables, now ?? -Infinity);
    const row = {
      id: r.id,
      state: 'booked',
      at: time?.from ?? null,
      until: time?.to ?? null,
      tables: [...new Set(own.map((t) => names[tables.indexOf(t)]))],
      why: null,
      next: null,
    };
    const status = now === null ? null : statusOf(r, sim, now, now)?.status;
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
      row.next = own.map((t) => useOf(t, tables, byId, sim, now, now).next).find(Boolean) ?? null;
    }
    return { ...row, state: status ?? 'booked' };
  });
}
