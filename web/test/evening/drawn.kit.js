// The evening of the approved drawings, cut down to what the tests look at.
import { makeEnv, table } from '../helpers.js';
import { SIM } from './made.kit.js';

export const NOW = 1270; // 21:10

export const booking = (id, n, t, d, p, marks = {}) => ({ id, n, t, d, p, r: '', sh: 'A', ...marks });

export function drawn() {
  const reservations = [
    booking(1, 'Colombo', '19:30', 75, 6, { arr: 1170 }),
    booking(2, 'Gallo', '21:50', 90, 5),
    booking(3, 'Ricci', '20:15', 90, 5, { arr: 1215 }),
    booking(4, 'Giordano', '21:00', 120, 10),
    booking(5, 'Ferrari', '19:30', 90, 2, { arr: 1170, left: 1260 }),
    booking(6, 'Martini', '21:30', 90, 8),
  ];
  const tables = [
    // R1: Colombo, then Gallo.
    table({ x: 1100, y: 200, k: 2, p: 1, e: 1265 }),
    table({ x: 1100, y: 200, k: 2, p: 2, s: 1265 }),
    // R2: Ricci.
    table({ x: 1450, y: 200, k: 2, p: 3 }),
    // Q1: Giordano. S1: Ferrari, gone. R3: nobody. S2: set up later.
    table({ x: 1600, y: 800, k: 4, p: 4 }),
    table({ x: 200, y: 200, p: 5 }),
    table({ x: 1800, y: 200 }),
    table({ x: 500, y: 200, s: 1300 }),
  ];
  return { reservations, tables, env: makeEnv({}, reservations), sim: SIM };
}
