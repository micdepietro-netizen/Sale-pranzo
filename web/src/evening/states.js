// What the plan shows at a minute of the evening: what each table is doing, and
// how many people sit in each room.
import { ROOMS } from '../plan/rooms.js';
import { geometry } from '../tables/geom.js';
import { roomOfTable } from '../tables/place.js';
import { recordsOf, statusOf, useOf } from './groups.js';
import { eveningNames } from './names.js';
import { standsAt } from './timeline.js';

/**
 * @typedef {object} TableState
 * @property {number} i        index of the record in `tables`
 * @property {string} name     its name for the whole evening
 * @property {'seated'|'late'|'expected'|'reset'|'free'} state late: past the
 *   estimated end and not marked gone; expected: due and not marked arrived,
 *   only at the present minute
 * @property {{id:number,name:string,people:number}|null} who the group seated,
 *   late or expected
 * @property {number|null} from  when it sat down, or is due
 * @property {number|null} until when it leaves, or should have left; for a
 *   reset when the table is ready
 * @property {{id:number,name:string,people:number,at:number}|null} next
 */

/** The records standing at minute `at`, each with its state. */
export function tableStates(tables, reservations, env, sim, { at, now }) {
  const names = eveningNames(tables, env);
  const byId = new Map(reservations.map((r) => [r.id, r]));
  return tables.flatMap((t, i) => {
    if (!standsAt(t, at)) return [];
    const { holder, next } = useOf(t, tables, byId, sim, at, now);
    const state = holder?.status ?? 'free';
    const here = holder && state !== 'reset';
    return {
      i,
      name: names[i],
      state,
      who: here ? { id: holder.id, name: holder.name, people: holder.people } : null,
      from: here ? holder.from : null,
      until: state === 'reset' ? holder.ready : (holder?.until ?? null),
      next,
    };
  });
}

/**
 * The people at a table at minute `at`, room by room, out of the seats the
 * tables standing then have. A late group still counts, an expected one not.
 * @returns {{room:number,seated:number,seats:number}[]} one for each room
 */
export function seatedByRoom(tables, reservations, env, sim, { at, now }) {
  const rooms = ROOMS.map((_, room) => ({ room, seated: 0, seats: 0 }));
  for (const g of geometry(
    tables.filter((t) => standsAt(t, at)),
    env,
  )) {
    if (g.r >= 0) rooms[g.r].seats += g.n;
  }
  for (const r of reservations) {
    const status = statusOf(r, sim, at, now)?.status;
    if (status !== 'seated' && status !== 'late') continue;
    recordsOf(r.id, tables, at).forEach((t, k) => {
      const room = roomOfTable(t, env.p.merge);
      // A group on several tables says how many sit at each.
      if (room >= 0) rooms[room].seated += t.pp ?? (k ? 0 : +r.p);
    });
  }
  return rooms;
}
