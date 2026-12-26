// The list of reservations: how it reads, and what can be done to it.
import { eveningMinutes, hhmm, toMinutes } from '../../core/format.js';
import { ROOMS } from '../../plan/rooms.js';
import { reservationsFromPlan } from '../../reservations/fromplan.js';
import { generateReservations } from '../../reservations/generate.js';
import { newReservation, readTime, sortReservations } from '../../reservations/model.js';
import { DEFAULT_SIM } from '../../state/defaults.js';
import { presentMinute } from '../moment.js';
import { ctx, forgetArrangement, rememberBooking, rememberList, resById, rev } from '../context.js';
import { setGroup } from '../../tables/sides.js';
import { newReservationId } from '../live/connection.js';
import { save } from '../storage.js';
import { busy, camera, panel, room, section, wide } from '../view.js';
import { stateNote } from '../sections/bookings/states.js';
import { chosen } from '../plan/home.js';
import { openCard } from './tables.js';

const SHAPE_NAMES = { I: 'in linea', L: 'a L', U: 'a U' };

const peopleOf = (list) => list.reduce((sum, r) => sum + (+r.p || 0), 0);

/**
 * Where an arrival falls in an evening that opens at `open`; a time that cannot
 * be read, which an older list may hold, comes last.
 */
const inEvening = (time, open) => {
  const read = readTime(time);
  return read ? eveningMinutes(read, open) : Number.MAX_SAFE_INTEGER;
};

/** The reservations of each arrival time, earliest first. */
export function groupByTime(res, open = ctx.SIM?.open ?? toMinutes(DEFAULT_SIM.open)) {
  const times = new Map();
  for (const r of res) times.set(r.t, [...(times.get(r.t) ?? []), r]);
  return [...times]
    .sort(([a], [b]) => inEvening(a, open) - inEvening(b, open))
    .map(([time, list]) => ({ time, list, people: peopleOf(list) }));
}

/** The tables of a reservation, by their index. */
export const tablesOf = (r, tables) => tables.flatMap((t, i) => (t.p === r.id ? [i] : []));

/** The mark and the second line of reservation r, which is the k-th of the list. */
export function bookingState(r, k, { S, A, SIM, unplaced }) {
  const own = tablesOf(r, S.tables);
  const out = SIM?.out[k];
  // On an empty plan the simulation loses everybody: nothing was tried.
  const reason = S.tables.length ? out?.lost : undefined;
  if (reason || unplaced.includes(r.id)) {
    const why = reason ?? (!readTime(r.t) && 'orario non valido');
    const note = why ? 'senza tavolo, ' + why : 'senza tavolo';
    return { mark: '!', room: -1, state: 'lost', note };
  }
  const time = readTime(r.t);
  let when = ['orario non valido'];
  if (time) {
    const arrival = eveningMinutes(time, SIM.open);
    const late = out?.s > Math.max(SIM.open, arrival) && 'al tavolo alle ' + hhmm(out.s);
    when = [late, 'fino alle ' + hhmm(out?.e ?? arrival + +r.d)];
  }
  const note = [...when, ROOMS.find((R) => R.k === r.r)?.name, SHAPE_NAMES[r.sh], r.tv > 1 && `su ${r.tv} tavoli`]
    .filter(Boolean)
    .join(', ');
  if (!own.length) return { mark: '', room: -1, state: 'none', note };
  return { ...tableMark(own, A), note };
}

/** The mark of a reservation with the tables `own`. */
function tableMark(own, A) {
  const first = A.g[own[0]];
  const more = own.length > 1 ? ` +${own.length - 1}` : '';
  return { mark: first.id + more, room: first.r, state: 'table' };
}

/**
 * bookingState of an evening with a date or with times, from its
 * reservationStates row: what was tried by the simulation is not said.
 */
export function timedState(r, row, { S, A, unplaced }) {
  const note = [
    stateNote(row, unplaced.includes(r.id)),
    ROOMS.find((R) => R.k === r.r)?.name,
    SHAPE_NAMES[r.sh],
    r.tv > 1 && `su ${r.tv} tavoli`,
  ]
    .filter(Boolean)
    .join(', ');
  const own = tablesOf(r, S.tables);
  if (own.length) return { ...tableMark(own, A), note, late: row.state === 'late' };
  // Before any table is on the plan nobody has been left out.
  return S.tables.length ? { mark: '!', room: -1, state: 'lost', note } : { mark: '', room: -1, state: 'none', note };
}

/**
 * The time groups in two columns of about the same height, in their order. A
 * time may go on in the second column, marked continued, with at least 2 rows
 * on each side; the first part keeps the total of its rows. fits is how many
 * rows a column shows: one time that fits stays whole.
 */
export function columnsOf(groups, fits = 0) {
  // A heading is about as high as this much of a row.
  const height = (list) => list.reduce((sum, g) => sum + g.list.length + 0.8, 0);
  if (groups.length === 1 && height(groups) <= fits) return [groups, []];
  let best = [groups, []];
  let tallest = Infinity;
  const consider = (left, right) => {
    const h = Math.max(height(left), height(right));
    if (h < tallest) [best, tallest] = [[left, right], h];
  };
  // Between two times first, so that it wins when it is as good.
  for (let i = 1; i <= groups.length; i++) consider(groups.slice(0, i), groups.slice(i));
  groups.forEach((g, i) => {
    for (let k = g.list.length - 2; k >= 2; k--) {
      consider(
        [...groups.slice(0, i), { ...g, list: g.list.slice(0, k), total: g.list.length }],
        [{ ...g, list: g.list.slice(k), continued: true }, ...groups.slice(i + 1)],
      );
    }
  });
  return best;
}

/** The list in one of the orders of the menu; 'come' is as it was entered. */
export function sorted(order) {
  const { S, A } = ctx;
  const roomIndex = (r) => {
    const i = S.tables.findIndex((t) => t.p === r.id);
    return i >= 0 ? A.g[i].r : r.r ? 'SRQ'.indexOf(r.r) + 0.5 : 9;
  };
  return sortReservations([...S.res], order, roomIndex);
}

export function add() {
  if (busy.peek()) return null;
  const r = newReservation(newReservationId());
  // Once the evening has begun a new group comes from now on.
  const now = presentMinute();
  if (now !== null && now >= (toMinutes(ctx.S.sim.open) || 0)) r.t = hhmm(Math.ceil(now / 30) * 30);
  ctx.S.res.unshift(r);
  ctx.refresh();
  return r.id;
}

/**
 * Writes the value, as part of the step of "Annulla" of this visit of the panel;
 * without a visit it is no step.
 */
function writeValue(r, key, value, visit) {
  const done = visit && rememberBooking(visit);
  r[key] = value;
  done?.();
}

/** Writes one of today's fields of a reservation, saved at once. */
export function setField(id, key, value, visit) {
  const r = resById(id);
  if (!r || busy.peek() || r[key] === value) return;
  writeValue(r, key, value, visit);
  ctx.refresh();
}

// At most four times a second, so that a held button stays quick.
const PAUSE = 250;
let last = -PAUSE;
let timer = 0;

function calculate() {
  clearTimeout(timer);
  timer = 0;
  last = performance.now();
  ctx.refresh();
}

/** setField for the values of less and more: the value changes at once. */
export function setCount(id, key, value, visit) {
  const r = resById(id);
  if (!r || busy.peek() || r[key] === value) return;
  writeValue(r, key, value, visit);
  const wait = last + PAUSE - performance.now();
  if (wait <= 0) return calculate();
  // Saved and shared now: the app may be closed, or a change of another arrive,
  // before the calculation.
  save();
  ctx.changed();
  timer ||= setTimeout(calculate, wait);
  rev.value = rev.peek() + 1;
}

/** Calculates now what is still waiting. */
export function flushCount() {
  if (timer) calculate();
}

export function remove(id) {
  const at = ctx.S.res.findIndex((r) => r.id === id);
  if (at < 0 || busy.peek()) return;
  const done = rememberList();
  ctx.S.res.splice(at, 1);
  ctx.S.tables.forEach((t) => t.p === id && setGroup(t, null));
  ctx.unplaced = ctx.unplaced.filter((other) => other !== id);
  done();
  ctx.refresh();
}

/** Puts a new list in place of the old one, whose tables become free. */
export function replace(list) {
  if (busy.peek()) return;
  const replaced = rememberList(true);
  ctx.S.res = list;
  replaced();
  ctx.S.tables.forEach((t) => setGroup(t, null));
  forgetArrangement();
  ctx.refresh();
}

export function listFromPlan() {
  if (!ctx.S.tables.length || busy.peek()) return;
  const replaced = rememberList(true);
  ctx.S.res = reservationsFromPlan(ctx.S.tables, ctx.A.g, ctx.S.res, newReservationId);
  replaced();
  forgetArrangement();
  ctx.refresh();
}

/** gen is {n, mode, m: [four percentages], seed}, within today's limits. */
export function example(gen) {
  if (busy.peek()) return;
  ctx.S.gen = {
    n: Math.min(200, Math.max(1, +gen.n || 1)),
    mode: gen.mode,
    m: gen.m.map((v) => Math.max(0, +v || 0)),
    seed: +gen.seed || 1,
  };
  replace(generateReservations(ctx.S.gen, newReservationId));
}

/** Opens the plan with the card of table i. */
export function seeInPlan(i) {
  panel.value = null;
  const r = ctx.A.g[i].r;
  if (!wide.peek() && r >= 0) {
    room.value = r;
    camera.value = chosen(camera.peek());
  }
  openCard(i);
  section.value = 'plan';
}
