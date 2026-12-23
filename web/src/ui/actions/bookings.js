// The list of reservations: how it reads, and what can be done to it.
import { hhmm, toMinutes } from '../../core/format.js';
import { ROOMS } from '../../plan/rooms.js';
import { reservationsFromPlan } from '../../reservations/fromplan.js';
import { generateReservations } from '../../reservations/generate.js';
import { newReservation, sortReservations } from '../../reservations/model.js';
import { ctx, remember, resById, rev } from '../context.js';
import { newReservationId } from '../live/connection.js';
import { busy, panel, room, section, wide } from '../view.js';
import { autoArrange } from './layout.js';
import { select } from './tables.js';

const SHAPE_NAMES = { I: 'in linea', L: 'a L', U: 'a U' };

const peopleOf = (list) => list.reduce((sum, r) => sum + (+r.p || 0), 0);

/** An arrival before six in the morning belongs to the end of the evening. */
const inEvening = (time) => {
  const minutes = toMinutes(time);
  return minutes < 6 * 60 ? minutes + 24 * 60 : minutes;
};

/** The reservations of each arrival time, earliest first. */
export function groupByTime(res) {
  const times = new Map();
  for (const r of res) times.set(r.t, [...(times.get(r.t) ?? []), r]);
  return [...times]
    .sort(([a], [b]) => inEvening(a) - inEvening(b))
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
    const note = reason ? 'senza tavolo, ' + reason : 'senza tavolo';
    return { mark: '!', room: -1, state: 'lost', note };
  }
  const arrival = toMinutes(r.t);
  const end = out?.e ?? arrival + +r.d;
  const note = [
    out?.s > Math.max(SIM.open, arrival) && 'al tavolo alle ' + hhmm(out.s),
    'fino alle ' + hhmm(end),
    ROOMS.find((R) => R.k === r.r)?.name,
    SHAPE_NAMES[r.sh],
    r.tv > 1 && `su ${r.tv} tavoli`,
  ]
    .filter(Boolean)
    .join(', ');
  if (!own.length) return { mark: '', room: -1, state: 'none', note };
  const first = A.g[own[0]];
  const more = own.length > 1 ? ` +${own.length - 1}` : '';
  return { mark: first.id + more, room: first.r, state: 'table', note };
}

/** The time groups in two columns of about the same height, in their order. */
export function columnsOf(groups) {
  // A heading is about as high as this much of a row.
  const height = (list) => list.reduce((sum, g) => sum + g.list.length + 0.8, 0);
  let best = 0;
  let tallest = Infinity;
  for (let i = 1; i <= groups.length; i++) {
    const h = Math.max(height(groups.slice(0, i)), height(groups.slice(i)));
    if (h < tallest) [best, tallest] = [i, h];
  }
  return [groups.slice(0, best), groups.slice(best)];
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
  ctx.S.res.unshift(r);
  ctx.refresh();
  return r.id;
}

/** Writes one of today's fields of a reservation, saved at once. */
export function setField(id, key, value) {
  const r = resById(id);
  if (!r || busy.peek() || r[key] === value) return;
  r[key] = value;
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
export function setCount(id, key, value) {
  const r = resById(id);
  if (!r || busy.peek() || r[key] === value) return;
  r[key] = value;
  const wait = last + PAUSE - performance.now();
  if (wait <= 0) return calculate();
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
  ctx.S.res.splice(at, 1);
  ctx.S.tables.forEach((t) => t.p === id && (t.p = null));
  ctx.unplaced = ctx.unplaced.filter((other) => other !== id);
  ctx.refresh();
}

/** Puts a new list in place of the old one, whose tables become free. */
export function replace(list) {
  if (busy.peek()) return;
  ctx.S.res = list;
  ctx.S.tables.forEach((t) => (t.p = null));
  ctx.unplaced = [];
  ctx.refresh();
}

export function listFromPlan() {
  if (!ctx.S.tables.length || busy.peek()) return;
  remember();
  ctx.S.res = reservationsFromPlan(ctx.S.tables, ctx.A.g, ctx.S.res, newReservationId);
  ctx.unplaced = [];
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

export function arrange() {
  if (busy.peek()) return;
  panel.value = null;
  section.value = 'plan';
  autoArrange();
}

/** Opens the plan with table i touched. */
export function seeInPlan(i) {
  panel.value = null;
  const r = ctx.A.g[i].r;
  if (!wide.peek() && r >= 0) room.value = r;
  select(i);
  section.value = 'plan';
}
