// The seats chosen by hand on each side of a table ("Manuale"), and the mirrors.
import { sideOfZone, sidesOf } from './shape.js';

/** The most seats one side can be given. */
export const MOST_SEATS = 99;

/** How many sides the outline has; enough of the shape is read for a saved record. */
export function sideCount(t) {
  if (t.sh === 'L' && t.k > 1) return 6;
  return t.sh === 'U' && t.k > 2 ? 8 : 4;
}

/** How many of the chair zones sit on each side, in the order of sidesOf. */
export function sideSeats(t, zones) {
  const out = sidesOf(t).map(() => 0);
  for (const z of zones) out[sideOfZone(t, z)]++;
  return out;
}

/**
 * Which of the two mirrors are on. The eight positions of a shape are the two
 * mirrors on or off, on the table as made or turned by one quarter.
 */
export function mirrorsOf(t) {
  const rot = t.rot || 0;
  if (!t.mir) return { vertical: rot >= 2, horizontal: rot >= 2 };
  return { vertical: rot === 1 || rot === 2, horizontal: rot === 0 || rot === 3 };
}

/**
 * Flips the table as it is on screen, top to bottom ('vertical') or left to
 * right ('horizontal'). shape() mirrors first and turns after, so the turn is
 * taken the other way round.
 */
export function mirror(t, axis) {
  t.rot = ((axis === 'vertical' ? 6 : 4) - (t.rot || 0)) % 4;
  t.mir = t.mir ? 0 : 1;
}

/** The record without the seats chosen for it: itself when it has none. */
export function plain(t) {
  if (t.manual === undefined && t.sides === undefined) return t;
  const out = { ...t };
  delete out.manual;
  delete out.sides;
  return out;
}

/** Which heads have chairs: on a manual table the number of a head side says it. */
export function headsOn(t) {
  if (!t.manual) return t.h;
  const out = [...t.h];
  sidesOf(t).forEach(({ head }, i) => {
    if (head >= 0 && t.sides[i] != null) out[head] = +(t.sides[i] > 0);
  });
  return out;
}

/** After a change of t from `was`: another shape or number of sides drops the chosen seats. */
export function reseat(t, was) {
  if ((t.sh || 'I') === (was.sh || 'I') && sideCount(t) === sideCount(was)) return;
  delete t.manual;
  delete t.sides;
}

const seats = (n) => n === null || (Number.isInteger(n) && n >= 0 && n <= MOST_SEATS);

/**
 * Drops what cannot be right: manual is 1 or missing, sides one number or null
 * for each side. Sides without manual are kept: they are remembered.
 */
export function cleanSeats(t) {
  if ('manual' in t && t.manual !== 1) delete t.manual;
  const good = Array.isArray(t.sides) && t.sides.length === sideCount(t) && t.sides.every(seats);
  if (good) return t;
  if ('sides' in t || t.manual) {
    delete t.manual;
    delete t.sides;
  }
  return t;
}
