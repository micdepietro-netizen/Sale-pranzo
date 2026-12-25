// Two evenings where the search alone left a group out although there is room:
// the sizes, times, wishes and settings as they were met, the names invented.
import { table } from '../helpers.js';

/** The floor of one of the two, and the closer seats of the other. */
export const WIDE = { doors: true, merge: false, rows: true, comfort: 'comodo', seat: 40, main: 80 };
export const CLOSE = { doors: true, merge: false, rows: true, comfort: 'compatto', seat: 35, main: 60 };

// id, people, time, room, heads; all for two hours, rows of tables except the one in L.
export const EIGHTEEN = [
  [11, 20, '20:00', 'Q', 'si', 'I'],
  [8, 20, '21:30', 'Q', 'si', 'I'],
  [6, 20, '20:30', 'Q', 'si', 'I'],
  [1, 12, '20:30', 'Q', 'si', 'I'],
  [2, 10, '20:45', 'R', 'si', 'I'],
  [5, 9, '20:00', 'R', '', 'I'],
  [9, 8, '20:30', 'R', 'si', 'I'],
  [15, 7, '19:30', 'Q', '', 'L'],
  [17, 6, '19:30', 'R', 'si', 'I'],
  [12, 6, '20:30', 'S', 'si', 'I'],
  [7, 6, '20:45', 'S', 'si', 'I'],
  [4, 6, '20:30', 'S', 'si', 'I'],
  [14, 5, '20:30', 'R', '', 'I'],
  [18, 4, '19:30', 'S', 'si', 'I'],
  [13, 4, '20:00', 'S', 'no', 'I'],
  [16, 2, '20:30', 'R', 'no', 'I'],
  [10, 4, '21:00', 'R', 'si', 'I'],
  [3, 9, '20:45', 'R', '', 'I'],
];
export const TWENTY = [
  [10, 20, '20:00', 'Q', 'si', 'I'],
  [8, 20, '21:30', 'Q', 'si', 'I'],
  [6, 20, '20:30', 'Q', 'si', 'I'],
  [1, 12, '20:30', 'R', 'si', 'I'],
  [2, 10, '20:45', 'R', 'si', 'I'],
  [5, 9, '20:00', 'Q', 'no', 'I'],
  [9, 8, '20:30', 'R', 'no', 'I'],
  [14, 7, '19:30', 'S', '', 'I'],
  [15, 6, '19:30', 'Q', '', 'I'],
  [11, 6, '20:30', 'S', 'no', 'I'],
  [7, 6, '20:45', 'R', 'no', 'I'],
  [13, 5, '20:30', 'S', '', 'I'],
  [16, 4, '19:30', 'S', 'no', 'I'],
  [12, 4, '20:00', 'S', 'no', 'I'],
  [4, 6, '20:30', 'R', 'no', 'I'],
  [3, 9, '20:45', 'Q', '', 'I'],
  [17, 4, '20:30', 'R', 'no', 'I'],
  [20, 4, '20:30', 'R', 'no', 'I'],
  [19, 2, '20:30', 'R', 'no', 'I'],
  [18, 2, '20:30', 'R', 'no', 'I'],
];
// Shape, modules, angle, turned, the two heads, x, y, group.
export const STANDING = [
  ['I', 9, 0, 0, 1, 1, 1532, 755, 11],
  ['I', 9, 0, 0, 1, 1, 1532, 970, 6],
  ['I', 9, 0, 0, 1, 1, 1532, 1185, 8],
  ['I', 5, 0, 0, 1, 1, 1532, 1400, 1],
  ['I', 4, 0, 0, 1, 0, 1072, 150, 5],
  ['I', 4, 0, 0, 1, 1, 1482, 150, 2],
  ['L', 1, 2, 1, 1, 0, 2022, 1400, 15],
  ['I', 3, 0, 0, 1, 1, 1302, 365, 9],
  ['I', 2, 0, 0, 1, 1, 545, 150, 4],
  ['I', 2, 0, 1, 1, 1, 795, 275, 12],
  ['I', 2, 0, 0, 1, 1, 330, 325, 7],
  ['I', 2, 0, 1, 0, 0, 330, 75, 13],
  ['I', 1, 0, 0, 1, 1, 1627, 515, 10],
  ['I', 4, 0, 0, 1, 0, 1792, 365, 3],
  ['I', 2, 0, 0, 1, 1, 1937, 150, 17],
  ['I', 2, 0, 1, 1, 0, 2202, 480, 14],
  ['I', 1, 0, 0, 0, 0, 2187, 150, 16],
];

export const bookings = (rows, free) =>
  rows.map(([id, p, t, r, cap, sh]) => ({ id, n: `G${id}`, p, t, d: 120, r: free ? '' : r, cap, sh, tv: 1 }));
export const standing = () =>
  STANDING.map(([sh, k, a, rot, h0, h1, x, y, p]) => table({ sh, k, a, rot, h: [h0, h1], x, y, p }));
