// What the plan shows at a minute of the evening: what each table is doing, and
// how many people sit in each room.
import { ROOMS } from '../plan/rooms.js';
import { geometry } from '../tables/geom.js';
import { roomOfTable } from '../tables/place.js';
import { floorAt, groupStatus, peopleAt, recordsOf, useOf } from './groups.js';
import { tableNames } from './names.js';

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
 * and those a group is still at although they were due to be carried away. moves,
 * those of checkEvening, let `next` follow such a table to where it goes.
 */
export function tableStates(tables, reservations, env, sim, { at, now, moves }) {
  const names = tableNames(tables, env);
  const context = { tables, byId: new Map(reservations.map((r) => [r.id, r])), sim, at, now, moves };
  return floorAt(context).map((t) => {
    const i = tables.indexOf(t);
    const { holder, next } = useOf(t, context);
    const state = holder?.status ?? 'free';
    const here = holder && state !== 'reset';
    return {
      i,
      name: names[i],
      state,
      who: here ? { id: holder.id, name: holder.name, people: holder.people } : null,
      marked: Boolean(here && holder.marked),
      from: here ? holder.from : null,
      until: state === 'reset' ? holder.ready : (holder?.until ?? null),
      next,
    };
  });
}

/**
 * The people at a table at minute `at`, room by room, out of the seats the
 * tables on the floor then have. A late group still counts, an expected one not.
 * @returns {{room:number,seated:number,seats:number}[]} one for each room
 */
export function seatedByRoom(tables, reservations, env, sim, { at, now }) {
  const context = { tables, byId: new Map(reservations.map((r) => [r.id, r])), sim, at, now };
  const rooms = ROOMS.map((_, room) => ({ room, seated: 0, seats: 0 }));
  for (const g of geometry(floorAt(context), env)) {
    if (g.r >= 0) rooms[g.r].seats += g.n;
  }
  for (const r of reservations) {
    const status = groupStatus(r, context)?.status;
    if (status !== 'seated' && status !== 'late') continue;
    const own = recordsOf(r.id, tables, at);
    for (const t of own) {
      const room = roomOfTable(t, env.p.merge);
      // A table another group has sat down at since is not counted twice.
      if (room >= 0 && useOf(t, context).holder?.id === r.id) rooms[room].seated += peopleAt(t, r, own);
    }
  }
  return rooms;
}
