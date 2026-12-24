// Who is at the tables now: what is said of each reservation and the two touches
// that record what really happened.
import { reservationStates } from '../../evening/reservations.js';
import { ctx, env, rememberList, resById } from '../context.js';
import { eveningNow, presentMinute } from '../moment.js';
import { busy } from '../view.js';

/** The state of every reservation at the present minute, by id. */
export function statesNow() {
  const { S } = ctx;
  const options = { now: presentMinute(), evening: eveningNow() };
  return new Map(reservationStates(S.res, S.tables, env(), S.sim, options).map((row) => [row.id, row]));
}

/**
 * "Arrivato": the group is at its table from this minute. Whoever was late on
 * that table, and had this group next, has gone by now: one step for both.
 */
export function arrive(id) {
  const now = presentMinute();
  const r = resById(id);
  if (now === null || !r || busy.peek()) return;
  const before = [...statesNow().values()].filter((row) => row.next?.id === id).map((row) => resById(row.id));
  const done = rememberList();
  r.arr = now;
  delete r.left;
  for (const earlier of before) earlier.left = now;
  done();
  ctx.refresh();
}

/** "Andato via": the table is left at this minute. */
export function leave(id) {
  const now = presentMinute();
  const r = resById(id);
  if (now === null || !r || busy.peek()) return;
  const done = rememberList();
  r.left = now;
  if (r.arr > now) delete r.arr;
  done();
  ctx.refresh();
}
