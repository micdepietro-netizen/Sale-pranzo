// The table of one booking: the question to the engine while it is written, and
// what is written on the plan from the answer.
import { signal } from '@preact/signals';
import { eveningMinutes, toMinutes } from '../../core/format.js';
import { checkEvening } from '../../evening/check.js';
import { tableNames } from '../../evening/names.js';
import { readTime } from '../../reservations/model.js';
import { placeKey } from '../../tables/shape.js';
import { plain } from '../../tables/sides.js';
import { ctx, env, rememberBooking, rememberList, resById } from '../context.js';
import { presentMinute } from '../moment.js';
import { question, stockGiven, thePlanner } from '../planning.js';
import { busy } from '../view.js';
import { satDown, seatedSince } from './proposals.js';
import { recordsOf } from './records.js';

/** The bookings whose people, time or wishes were written since their last save. */
export const written = new Set();

// The names of the groups change no answer.
const asText = (value) => JSON.stringify(value, (key, v) => (key === 'n' ? undefined : v));

/** Equal as long as nothing the engine reads has changed. */
export const signature = (id) => asText([id, question()]);

/** As signature, but the time that passes is no change. */
export const evening = (id) => asText([id, question({ now: null })]);

/** Why a change waiting to be confirmed cannot be made any more, in a sentence; '' when it can. */
export function refusal({ id, sig, now, proposal }) {
  const sat = seatedSince(proposal.tables, now);
  if (sat.length) return satDown(sat);
  return evening(id) === sig ? '' : 'La serata è cambiata: guarda di nuovo chi cambia tavolo';
}

/** Whether a question about this booking makes sense. */
export const askable = (r) => !!r && r.left == null && !!readTime(r.t);

export const hasTable = (tables, id) => tables.some((t) => t.p === id);

/** Whether a booking without a table asks for a time the clock has passed. */
export function isPast(r) {
  const now = presentMinute();
  const time = readTime(r.t);
  return now !== null && !!time && r.arr == null && eveningMinutes(time, toMinutes(ctx.S.sim.open)) < now;
}

/** Whether any group of the list has a table: the evening has been arranged. */
export const arranged = () => ctx.S.tables.some((t) => t.p != null && resById(t.p));

/** The groups that have a table in `from` and none in `to`. */
const losers = (from, to) => from.filter((t) => t.p != null && resById(t.p) && !hasTable(to, t.p));

const sameRecords = (a, b) =>
  a.length === b.length &&
  String(a.map((t) => JSON.stringify(t)).sort()) === String(b.map((t) => JSON.stringify(t)).sort());

// The last answer, so that a save does not ask again what was just answered.
let last = null;

export async function askFit(id) {
  const sig = signature(id);
  if (last?.sig !== sig) {
    const answer = await thePlanner().fit(question({ reservation: resById(id) }));
    last = { sig, answer };
  }
  return last;
}

/** The other times of a booking: {times, complete}, or null. See otherTimes. */
export const askTimes = (id) => thePlanner().times(question({ reservation: resById(id) }));

/** The warnings the evening would get with these tables, and does not have now. */
export function newWarnings(tables) {
  const { S } = ctx;
  const sim = { ...S.sim, now: presentMinute() };
  const limits = { stock: S.sim.stock ?? null, maxMoves: S.sim.maxMoves ?? null };
  const warnings = (list) =>
    checkEvening(list, S.res, env(), sim, limits, new Map(), { names: tableNames(list, env()) }).warnings;
  // A wait already told stays the same one when its table changes name.
  const same = (w) => w.replace(/^[^:]+: (?=.* attende, prenotazione )/, '');
  const now = new Set(warnings(S.tables).map(same));
  return warnings(tables).filter((w) => !now.has(same(w)));
}

/**
 * Puts these tables on the plan, unless somebody would be left without: a step
 * of "Annulla", the same as what the visit of the booking wrote, if any.
 */
export function write(tables, visit) {
  if (busy.peek() || sameRecords(ctx.S.tables, tables) || losers(ctx.S.tables, tables).length) return;
  const done = visit ? rememberBooking(visit) : rememberList();
  ctx.S.tables = recordsOf(tables);
  ctx.sel = -1;
  done();
  ctx.refresh();
}

/**
 * What the last answer said of a booking, for the list: 'misfit' when its table
 * no longer serves, 'free' when it has none and there is a place. It holds while the booking and its tables stay as they were.
 */
export const answers = signal(new Map());

const asked = (id) => {
  const r = resById(id);
  const own = ctx.S.tables.filter((t) => t.p === id);
  return JSON.stringify([r?.p, r?.t, r?.d, r?.r, r?.sh, r?.cap, r?.tv, own]);
};

export function answerOf(id) {
  const said = answers.value.get(id);
  return said && said.key === asked(id) ? said.kind : null;
}

// Which bookings were marked, so that a reload can ask about them again.
const MARKED = 'simSaleMisfit';

const openEvening = () => JSON.stringify([ctx.S.name, ctx.S.opened, ctx.S.sim.date]);

function marked() {
  try {
    const { of, ids } = JSON.parse(localStorage.getItem(MARKED));
    return of === openEvening() ? ids : [];
  } catch {
    return [];
  }
}

function keepMarked(id, misfit) {
  const ids = marked();
  if (ids.includes(id) === misfit) return;
  const next = misfit ? [...ids, id] : ids.filter((other) => other !== id);
  try {
    localStorage.setItem(MARKED, JSON.stringify({ of: openEvening(), ids: next }));
  } catch (error) {
    // A full storage only loses the mark at the next reload.
    console.warn(error);
  }
}

let recalled = false;

/**
 * Works out again, once after the page is opened, the marks of before: one
 * question at a time, in the background.
 */
export async function recallMarks() {
  if (recalled) return;
  recalled = true;
  for (const id of marked()) {
    if (!stockGiven() || busy.peek()) return;
    if (!askable(resById(id)) || !hasTable(ctx.S.tables, id)) continue;
    const { sig, answer } = await askFit(id);
    // Changed meanwhile: whoever changed it will be told when it is saved.
    if (resById(id) && signature(id) === sig) noteAnswer(id, !!answer.tables && !answer.wall);
  }
}

export function noteAnswer(id, found) {
  const own = hasTable(ctx.S.tables, id);
  const kind = own ? (found ? null : 'misfit') : found ? 'free' : null;
  keepMarked(id, kind === 'misfit');
  if ((answers.peek().get(id)?.kind ?? null) === kind && (!kind || answers.peek().get(id).key === asked(id))) return;
  const next = new Map(answers.peek());
  if (kind) next.set(id, { kind, key: asked(id) });
  else next.delete(id);
  answers.value = next;
}

/**
 * Notes whether a booking without a table has no place: it is accepted all the
 * same, and the list says so.
 */
export function markFull(id, full) {
  if (hasTable(ctx.S.tables, id) || ctx.unplaced.includes(id) === full) return;
  ctx.unplaced = full ? [...ctx.unplaced, id] : ctx.unplaced.filter((other) => other !== id);
  ctx.refresh();
}

/**
 * Saving a booking: it gets the tables of the answer about the evening as it is
 * now. A table against the wall is never taken here.
 */
export async function save(id, visit) {
  const from = openEvening();
  // Another device may go on changing the evening: a few times are enough.
  for (let i = 0; i < 4; i++) {
    if (!stockGiven() || busy.peek() || !askable(resById(id))) return;
    const { sig, answer } = await askFit(id);
    // Another evening was opened meanwhile: its booking with this id is not this one.
    if (openEvening() !== from) return;
    if (!resById(id) || signature(id) !== sig) continue;
    if (answer.tables && !answer.wall) return write(answer.tables, visit);
    noteAnswer(id, false);
    return markFull(id, !isPast(resById(id)));
  }
}

/**
 * For a booking whose table no longer serves: the change of tables that seats it
 * by moving others, or null when there is none to propose.
 */
export async function proposeMoves(id, signal) {
  const sig = evening(id);
  const { tables, res } = ctx.S;
  // Only this booking is looking for a table: the others without one stay so.
  const input = question({
    tables: tables.map((t) => (t.p === id ? { ...plain(t), p: null } : t)),
    // Freed for the question alone: the seats chosen for it are still its own.
    held: tables,
    reservations: res.filter((r) => r.id === id || hasTable(tables, r.id)),
  });
  // Planning from nothing is left to "Disponi i tavoli": it moves whoever it can.
  const plan = await thePlanner().plan({ ...input, fromNothing: false }, { kind: 'updateEvening', signal });
  const proposal = plan?.proposal;
  if (!proposal?.changes.length || !hasTable(proposal.tables, id) || proposal.wall?.includes(id)) return null;
  if (losers(tables, proposal.tables).length) return null;
  const places = (list) => [...new Map(list.filter((t) => t.p === id).map((t) => [placeKey(t), t])).values()];
  const own = { id, from: places(tables), to: places(proposal.tables) };
  return { id, sig, now: input.now, proposal: { ...proposal, changes: [...proposal.changes, own] } };
}
