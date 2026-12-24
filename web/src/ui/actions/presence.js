// Who is at the tables now: what is said of each reservation and the two touches
// that record what really happened.
import { recordsOf } from '../../evening/groups.js';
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
 * Who has to have gone for group `id` to sit down now: whoever is late and had
 * it next, and whoever still sits, late or on time, where its table is. A group
 * not marked, due after this one, only sits by the clock and is left alone.
 */
export function sittingBefore(id) {
  const now = presentMinute();
  if (now === null) return [];
  const states = statesNow();
  const evening = eveningNow();
  const floorOf = (row) => recordsOf(row.id, evening.own(row.id), now);
  const mine = states.get(id);
  const own = mine ? floorOf(mine) : [];
  return [...states.values()]
    .filter((row) => {
      if (row.id === id) return false;
      if (row.next?.id === id) return true;
      if (row.state !== 'seated' && row.state !== 'late') return false;
      if (!row.marked && !(row.at < mine?.at)) return false;
      return floorOf(row).some((t) => own.some((u) => evening.near(u).has(t)));
    })
    .map((row) => resById(row.id));
}

/**
 * "Arrivato": the group is at its table from this minute. Whoever sat there
 * before has gone by now: one step for both.
 */
export function arrive(id) {
  const now = presentMinute();
  const r = resById(id);
  if (now === null || !r || busy.peek()) return;
  const before = sittingBefore(id);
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

/** "È ancora qui": the group marked as gone is still at its table. */
export function stillHere(id) {
  const r = resById(id);
  if (presentMinute() === null || r?.left == null || busy.peek()) return;
  const done = rememberList();
  delete r.left;
  done();
  ctx.refresh();
}
