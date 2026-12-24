// Evenings made by the engine, shared by the tests of what the screens read.
import { solve } from '../../src/engine/plan.js';
import { joinEvening, reuseEvening } from '../evenings.js';
import { makeEnv } from '../helpers.js';

export const SIM = { open: '19:30', reset: 20 };

const cache = new Map();

function solved(reservations, stock) {
  const env = makeEnv({}, reservations);
  const limits = { stock, maxMoves: 4 };
  const { best } = solve({ reservations, tables: [], env, sim: SIM, limits, work: 20000, seed: 1 });
  return { reservations, env, tables: best.tables };
}

/** The solutions the join evenings are built from, and the plans of the engine. */
export function madeEvenings() {
  if (!cache.size) {
    for (const seed of [1, 2, 3, 4, 5, 6, 8, 11]) {
      const { reservations, stock, solution } = joinEvening(seed);
      const env = makeEnv({}, reservations);
      cache.set(`join ${seed} built`, { reservations, env, tables: solution });
      cache.set(`join ${seed} solved`, solved(reservations, stock));
    }
    for (const seed of [1, 2]) cache.set(`reuse ${seed}`, solved(reuseEvening(seed).reservations, null));
  }
  return cache;
}
