// The present minute of an evening. The clock is the caller's.
import { eveningMinutes, toMinutes } from '../core/format.js';

const DAY = 24 * 60;

const leap = (y) => y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
const daysIn = (y, m) => (m === 2 && leap(y) ? 29 : [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]);

/** Whether day `b` is the one after `a`, both [year, month, day]. */
function follows([y, m, d], b) {
  const next = d < daysIn(y, m) ? [y, m, d + 1] : m < 12 ? [y, m + 1, 1] : [y + 1, 1, 1];
  return String(next) === String(b);
}

/**
 * The minute of the evening the clock shows, on the scale of the evening, or
 * null when the evening is of another day. After midnight it is still the
 * evening before, until six. With an empty opening time the evening opens at
 * midnight, so nothing after midnight belongs to the day before.
 * @param {string|undefined} date day of the evening, "2026-12-24"
 * @param {string} open opening time, "19:30"
 * @param {Date} clock the present time, read in local time
 * @returns {number|null}
 */
export function nowOf(date, open, clock) {
  if (!date) return null;
  const day = date.split('-').map(Number);
  const today = [clock.getFullYear(), clock.getMonth() + 1, clock.getDate()];
  const minute = eveningMinutes(`${clock.getHours()}:${clock.getMinutes()}`, toMinutes(open));
  const night = minute >= DAY;
  if (night ? !follows(day, today) : String(day) !== String(today)) return null;
  return minute;
}
