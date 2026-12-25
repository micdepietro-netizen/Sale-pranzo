// The groups of the list of Live, in the order a waiter looks for them.
import { interval } from './timeline.js';

/** A group may be marked as arrived from this many minutes before its time. */
const EARLY = 60;

/** Whether "Arrivato" may be pressed for r at minute now; a time that cannot be read does not say no. */
export const mayArrive = (r, now, sim) => !((interval(r, sim)?.from ?? now) - now > EARLY);

/** Numbers in order, what cannot be read last. */
const by = (value) => (a, b) => (value(a) ?? Infinity) - (value(b) ?? Infinity) || 0;

/**
 * @param {object[]} reservations
 * @param {Map<number, object>|null} states rows of reservationStates at the
 *   present minute, by id; null when there is none, and everybody is due
 * @param {object} sim
 * @returns {{late:object[],due:object[],seated:object[],gone:object[]}} late:
 *   the longest overdue first; due: by arrival, with those without a table;
 *   seated: by the time they leave; gone: the last to leave first
 */
export function liveList(reservations, states, sim) {
  const list = { late: [], due: [], seated: [], gone: [] };
  for (const r of reservations) {
    const state = states?.get(r.id)?.state;
    list[state === 'late' || state === 'seated' || state === 'gone' ? state : 'due'].push(r);
  }
  list.late.sort(by((r) => states.get(r.id).until));
  list.due.sort(by((r) => interval(r, sim)?.from));
  list.seated.sort(by((r) => states.get(r.id).until));
  list.gone.sort(by((r) => -states.get(r.id).at));
  return list;
}
