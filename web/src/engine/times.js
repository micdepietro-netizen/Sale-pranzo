// The other times for a group that has no table at its own, or only one against
// the wall: the nearest one before and the nearest one after, over the whole evening. Every
// time offered has been accepted by the same question the page asks when it is
// touched. No clock: a ceiling of work, so the same input gets the same answer.
import { hhmm } from '../core/format.js';
import { interval } from '../evening/timeline.js';

/** Minutes between two times tried. */
const STEP = 5;

/** The work, about a microsecond a unit here, after which no more times are tried. */
export const TIMES_WORK = 4000000;

/** The first and the last minute a group may be asked to come. */
function arrivals(booked, others, tables, sim, now) {
  // An opening time that cannot be read is no lower limit.
  const open = interval({ t: sim.open }, sim)?.from ?? 0;
  // Without a last arrival: once every table is ready again there is nothing new.
  const ends = others.map((r) => interval(r, sim)?.ready ?? 0);
  const changes = tables.flatMap((t) => [t.s ?? 0, t.e ?? 0]);
  // One step more: that minute may fall between two of the times tried.
  const last = interval({ t: sim.last ?? '' }, sim)?.from ?? Math.max(booked, ...ends, ...changes) + STEP;
  return { first: Math.max(open, now ?? 0), last };
}

/**
 * Tells apart the times of a group: two that start and end between the same
 * changes of the evening get the same answer.
 */
function between(others, tables, sim, now) {
  const spans = others.map((r) => interval(r, sim)).filter(Boolean);
  const cuts = [
    ...new Set(
      [...spans.flatMap((s) => [s.from, s.to, s.ready]), ...tables.flatMap((t) => [t.s, t.e]), now].filter(
        Number.isFinite,
      ),
    ),
  ];
  const rank = (v) => cuts.reduce((n, c) => n + (c < v) + (c <= v), 0);
  return ({ from, to, ready }) => [rank(from), rank(to), rank(ready)].join();
}

/**
 * @param {object} reservation the one asked, with a readable time
 * @param {{others:object[],tables:object[],sim:object,now:number|null}} evening the other
 *   groups and all the records
 * @param {{try:(r:object)=>boolean,accepts:(r:object)=>boolean,work:()=>number}} ask `try` is the
 *   cheap look at one time, `accepts` the whole question, asked before a time is offered
 * @returns {Generator<null,{times:string[],complete:boolean}>} a pause after each time tried;
 *   at most one time before the asked one and one after it, in order of time.
 *   complete: false when the ceiling of work stopped it, so there may be other times
 */
export function* nearTimes(reservation, { others, tables, sim, now }, ask) {
  const booked = interval({ t: reservation.t }, sim).from;
  const { first, last } = arrivals(booked, others, tables, sim, now);
  const kind = between(others, tables, sim, now);
  const refused = new Set();
  // The answer of each side, the earlier first.
  const near = [null, null];
  const times = () => near.filter(Boolean);
  let spent = 0;
  const open = (side, d) => !near[side] && (side ? booked + d <= last : booked - d >= first);
  for (let d = STEP; open(0, d) || open(1, d); d += STEP) {
    for (const side of [1, 0]) {
      const at = side ? booked + d : booked - d;
      if (!open(side, d) || at < first || at > last) continue;
      const r = { ...reservation, t: hhmm(at) };
      const key = kind(interval(r, sim));
      if (refused.has(key)) continue;
      if (spent + ask.work() >= TIMES_WORK) return { times: times(), complete: false };
      let found = ask.try(r);
      if (found) {
        const whole = ask.accepts(r);
        spent += whole.work;
        found = whole.found;
      }
      if (found) near[side] = r.t;
      else refused.add(key);
      yield null;
    }
  }
  return { times: times(), complete: true };
}
