// Occupancy of the tables over a whole evening. All times are minutes from
// midnight; an evening that runs past midnight keeps counting beyond 1440.
import { toMinutes } from '../core/format.js';

// Times before this hour are the night after an evening that opens later.
const DAY_START = 6 * 60;

/** "00:15" on the scale of the evening, or NaN when the time is empty or its hour is not a number. */
function eveningMinutes(time, sim) {
  if (!time) return NaN;
  const min = toMinutes(time);
  return min < DAY_START && toMinutes(sim.open) >= DAY_START ? min + 1440 : min;
}

/**
 * When a reservation keeps its table: from arrival to departure, and when the
 * table can be used again. Actual arrival (`arr`) and departure (`left`) win
 * over the estimate; they are minutes on the scale of the evening, past 1440
 * after midnight. A departure before the start counts as the start. With
 * `sim.now`, the present minute, a group marked as arrived and not as gone
 * leaves no earlier than now.
 * @param {{t?:string,d?:number|string,arr?:number,left?:number}} r
 * @param {{open:string,reset:number|string,now?:number|null}} sim
 * @returns {{from:number,to:number,ready:number}|null} null when the booked time is NaN
 */
export function interval(r, sim) {
  const booked = eveningMinutes(r.t, sim);
  if (Number.isNaN(booked)) return null;
  const from = r.arr ?? booked;
  let to = Math.max(from, r.left ?? from + Math.max(15, +r.d || 90));
  // Marked as arrived and not as gone: they are still there, whatever the estimate says.
  if (sim.now != null && r.arr != null && r.left == null) to = Math.max(to, sim.now);
  return { from, to, ready: to + (+sim.reset || 0) };
}

/** Whether table `t` is set up at minute `at`. */
export function standsAt(t, at) {
  return (t.s ?? -Infinity) <= at && at < (t.e ?? Infinity);
}

/**
 * The evening cut into spans during which the same tables are set up.
 * @param {{s?:number,e?:number}[]} tables
 * @returns {{from:number,to:number,idx:number[]}[]} in time order, covering all times
 */
export function moments(tables) {
  const cuts = [...new Set(tables.flatMap((t) => [t.s, t.e]).filter(Number.isFinite))].sort((a, b) => a - b);
  const out = [];
  for (const from of [-Infinity, ...cuts]) {
    const idx = tables.flatMap((t, i) => (standsAt(t, from) ? [i] : []));
    const prev = out.at(-1);
    if (prev && String(prev.idx) === String(idx)) continue;
    if (prev) prev.to = from;
    out.push({ from, to: Infinity, idx });
  }
  return out;
}
