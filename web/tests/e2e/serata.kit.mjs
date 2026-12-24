// A small timed evening with two moves, for the browser tests of Serata.
import { table } from '../../test/helpers.js';

const booking = (id, n, t, d, p, marks = {}) => ({ id, n, t, d, p, r: '', sh: 'A', ...marks });

/** At 21:40 R3 is joined to R2, at 22:05 two more; Colombo has not left R2. */
export const moving = (example, date = '2026-12-24') => ({
  ...example,
  section: 'evening',
  nid: 10,
  sim: { ...example.sim, date },
  res: [
    booking(1, 'Rossi', '21:45', 90, 8),
    booking(2, 'Marchetti', '22:30', 90, 8),
    booking(3, 'Colombo', '19:45', 60, 4, { arr: 1185 }),
  ],
  tables: [
    table({ id: 'a', x: 1100, y: 200, k: 2, e: 1300 }),
    table({ id: 'b', x: 1400, y: 200, p: 3, e: 1300 }),
    table({ id: 'c', x: 1100, y: 200, k: 3, s: 1300, p: 1 }),
    table({ id: 'd', x: 1100, y: 480, k: 2, e: 1325 }),
    table({ id: 'e', x: 1400, y: 480, e: 1325 }),
    table({ id: 'f', x: 1100, y: 480, k: 3, s: 1325, p: 2 }),
  ],
});
