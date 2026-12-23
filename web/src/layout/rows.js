// Le file orizzontali della Quadrata, come la usate per i tavoli grandi.
import { QUADRATA, ROOMS } from '../plan/rooms.js';
import { seatGap, wallClearance } from '../plan/rules.js';
import { newTable } from '../tables/shape.js';

/** Profondità dei pilastri lungo il lato della Quadrata verso la Rettangolare. */
const TOP_PILLARS = 36;

/** Posti del tavolo in linea più lungo che entra in una fila. */
export function rowCapacity(p) {
  const Q = ROOMS[QUADRATA];
  let best = 0;
  for (let k = 1; k <= 14; k++) {
    for (const h of [
      [1, 1],
      [0, 0],
    ]) {
      if (80 * k + (h[0] + h[1]) * p.chair <= Q.w) best = Math.max(best, 2 * k + h[0] + h[1]);
    }
  }
  return best || 2;
}

/** Coordinate y dei tavoli delle file, centrate nello spazio disponibile. */
export function rowsY(p) {
  const Q = ROOMS[QUADRATA];
  const c = p.chair;
  const depth = 80 + 2 * c;
  const gap = seatGap(p);
  const top = Q.y + TOP_PILLARS + wallClearance(p);
  const bottom = Q.y + Q.h - wallClearance(p);
  const space = bottom - top;
  const n = Math.max(1, Math.floor((space + gap) / (depth + gap)));
  const used = n * depth + (n - 1) * gap;
  const off = (space - used) / 2;
  return Array.from({ length: n }, (_, i) => Math.round((top + off + c + i * (depth + gap)) / 5) * 5);
}

/** I tavoli della festa: 9 moduli con i capotavola, centrati, una fila per ogni y. */
export function partyRows(p) {
  const Q = ROOMS[QUADRATA];
  const x = Math.round((Q.x + (Q.w - 720) / 2) / 5) * 5;
  return rowsY(p).map((y) => ({ ...newTable(), x, y, k: 9 }));
}
