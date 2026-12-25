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

/** The reservations among `rows` that have a table on the floor where `id` has one. */
function onItsTable(id, rows) {
  const now = presentMinute();
  const evening = eveningNow();
  const floorOf = (of) => recordsOf(of, evening.own(of), now);
  const own = floorOf(id);
  return rows.filter((row) => row.id !== id && floorOf(row.id).some((t) => own.some((u) => evening.near(u).has(t))));
}

const sits = (row) => row.state === 'seated' || row.state === 'late';

/** Who sits now where the table of group `id` is: it cannot come back to it. */
export function sittingNow(id, states) {
  if (presentMinute() === null) return [];
  return onItsTable(id, [...(states ?? statesNow()).values()].filter(sits)).map((row) => resById(row.id));
}

/**
 * Who has to have gone for group `id` to sit down now: whoever is late and had
 * it next, and whoever still sits, late or on time, where its table is. A group
 * not marked, due after this one, only sits by the clock and is left alone.
 */
export function sittingBefore(id, states = statesNow()) {
  if (presentMinute() === null) return [];
  const mine = states.get(id);
  const rows = [...states.values()].filter((row) => row.id !== id);
  const earlier = rows.filter((row) => sits(row) && (row.marked || row.at < mine?.at));
  const there = new Set([...rows.filter((row) => row.next?.id === id), ...onItsTable(id, earlier)]);
  return rows.filter((row) => there.has(row)).map((row) => resById(row.id));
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
  delete r.sentBy;
  // Noted on them, so that "Non ancora arrivato" brings them back, on any device.
  for (const earlier of before) Object.assign(earlier, { left: now, sentBy: id });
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
  delete r.sentBy;
  if (r.arr > now) delete r.arr;
  done();
  ctx.refresh();
}

/** "È ancora qui": the group marked as gone is still at its table. */
export function stillHere(id) {
  const r = resById(id);
  if (presentMinute() === null || r?.left == null || busy.peek() || sittingNow(id).length) return;
  const done = rememberList();
  delete r.left;
  delete r.sentBy;
  done();
  ctx.refresh();
}

/**
 * "Non ancora arrivato": the arrival was marked by mistake. The group is as
 * before, and so are those its "Arrivato" marked as gone.
 */
export function notArrived(id) {
  const r = resById(id);
  if (presentMinute() === null || r?.arr == null || r.left != null || busy.peek()) return;
  const done = rememberList();
  for (const other of ctx.S.res) {
    if (other.sentBy !== id || other.left !== r.arr) continue;
    delete other.left;
    delete other.sentBy;
  }
  delete r.arr;
  done();
  ctx.refresh();
}
