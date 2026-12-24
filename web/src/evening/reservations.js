// What the list of the reservations says of each one.
import { groupStatus, recordsOf, useOf } from './groups.js';
import { tableNames } from './names.js';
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
 * @param {{now:number|null,missing?:{id:number,why:string}[],moves?:object[]}} options missing
 *   as in a plan of planEvening, moves those of checkEvening
 * @returns {ReservationState[]}
 */
export function reservationStates(reservations, tables, env, sim, { now, missing = [], moves }) {
  const names = tableNames(tables, env);
  const context = { tables, byId: new Map(reservations.map((r) => [r.id, r])), sim, at: now, now, moves };
  return reservations.map((r) => {
    const time = interval(r, sim);
    const own = recordsOf(r.id, tables, now ?? -Infinity);
    const row = {
      id: r.id,
      state: 'booked',
      at: time?.from ?? null,
      until: time?.to ?? null,
      marked: r.arr != null,
      tables: [...new Set(own.map((t) => names[tables.indexOf(t)]))],
      why: null,
      next: null,
    };
    const status = now === null ? null : groupStatus(r, context)?.status;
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
      row.next = own.map((t) => useOf(t, context).next).find(Boolean) ?? null;
    }
    return { ...row, state: status ?? 'booked' };
  });
}
