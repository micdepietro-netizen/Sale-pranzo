// What the tests of one more reservation share.
import assert from 'node:assert/strict';
import { fitGroup } from '../../src/engine/insert.js';
import { solve } from '../../src/engine/plan.js';
import { checkEvening } from '../../src/evening/check.js';
import { DEFAULT_ZONES, SAMPLE_PARTIES } from '../../src/state/defaults.js';
import { geometry } from '../../src/tables/geom.js';
import { makeEnv, table } from '../helpers.js';

export const SIM = { open: '19:30', reset: 20 };
export const LIMITS = { stock: null, maxMoves: 4 };

export function inputFor(reservations, fields) {
  return {
    reservations,
    tables: [],
    env: makeEnv({ zones: DEFAULT_ZONES }, reservations),
    sim: SIM,
    limits: LIMITS,
    work: 600000,
    seed: 1,
    ...fields,
  };
}

export const group = (id, p, t, fields) => ({ id, n: `G${id}`, t, d: 120, p, r: '', sh: 'A', ...fields });
export const stocked = (stock) => ({ limits: { stock, maxMoves: 4 } });
/** Two modules in line without heads, four seats, well inside the Quadrata. */
export const four = (fields) => table({ x: 1600, y: 800, k: 2, h: [0, 0], ...fields });
export const seatsOfGroup = (tables, id, env) =>
  geometry(tables, env).reduce((s, g, i) => s + (tables[i].p === id ? g.n : 0), 0);
export const own = (tables, id) => tables.filter((t) => t.p === id);
export const spot = (t) => [t.x, t.y];
export const NOWHERE = { tables: null, times: [] };

export function assertClean(tables, reservations, input) {
  assert.deepEqual(checkEvening(tables, reservations, input.env, SIM, input.limits).warnings, []);
}

/** The result of adding `r`, verified against the whole evening. */
export function fit(tables, r, input) {
  const out = fitGroup(tables, r, input);
  assert.ok(out.tables, `no room, times ${out.times}`);
  assert.deepEqual(out.times, []);
  const all = [...input.reservations.filter((x) => x.id !== r.id), r];
  assertClean(out.tables, all, { ...input, env: makeEnv({ zones: DEFAULT_ZONES }, all) });
  assert.ok(seatsOfGroup(out.tables, r.id, input.env) >= r.p);
  return out.tables;
}

export const SEVENTEEN = SAMPLE_PARTIES.map((p, i) => group(i + 1, p, '20:30'));
let plan = null;
/** The tables of the 17 groups, planned once. */
export const planned = () => (plan ??= solve(inputFor(SEVENTEEN)).best.tables);

/** A reservation is asked again, as it was or changed: the records in any order. */
export const sorted = (tables) => tables.map((t) => JSON.stringify([t.x, t.y, t.p, t.s, t.e])).sort();
export const comfortable = (reservations, fields) =>
  inputFor(reservations, { env: makeEnv({ zones: DEFAULT_ZONES, comfort: 'comodo' }, reservations), ...fields });
export const ROSSI = group(1, 4, '19:30', { n: 'Rossi' });

/** Five straight tables that fill the Quadrata, the first place left there refused. */
export function fullQuadrata() {
  const spots = [
    [1512, 755, 4, 0],
    [1922, 755, 3, 1],
    [1457, 970, 2, 0],
    [1787, 970, 1, 0],
    [2082, 970, 1, 1],
  ];
  return {
    reservations: spots.map((_, i) => group(i + 1, 1, '20:30')),
    tables: spots.map(([x, y, k, h], i) => table({ x, y, k, h: [h, h], p: i + 1 })),
  };
}
