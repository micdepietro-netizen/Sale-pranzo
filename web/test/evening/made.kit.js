// Evenings made by the engine, shared by the tests of what the screens read.
import { solve } from '../../src/engine/plan.js';
import { joinEvening, reuseEvening, tightEvening } from '../evenings.js';
import { makeEnv } from '../helpers.js';

export const SIM = { open: '19:30', reset: 20 };

const cache = new Map();

function solved(reservations, stock, work) {
  const env = makeEnv({}, reservations);
  const limits = { stock, maxMoves: 4 };
  // One search alone: the other starts would seat more with fewer joins and splits to read.
  const { best } = solve({ reservations, tables: [], env, sim: SIM, limits, work, seed: 1, starts: false });
  return { reservations, env, tables: best.tables };
}

/** The solutions the join evenings are built from, and the plans of the engine. */
export function madeEvenings() {
  if (!cache.size) {
    for (const seed of [1, 2, 3, 4, 5, 6, 8, 11]) {
      const { reservations, stock, solution } = joinEvening(seed);
      const env = makeEnv({}, reservations);
      cache.set(`join ${seed} built`, { reservations, env, tables: solution });
      cache.set(`join ${seed} solved`, solved(reservations, stock, 20000));
    }
    for (const seed of [1, 2]) cache.set(`reuse ${seed}`, solved(reuseEvening(seed).reservations, null, 20000));
    // With all its work the engine joins and splits during service on these.
    for (const [kind, make, seed] of [
      ['join', joinEvening, 4],
      ['tight', tightEvening, 7],
      ['tight', tightEvening, 8],
    ]) {
      const { reservations, stock } = make(seed);
      cache.set(`${kind} ${seed} worked`, solved(reservations, stock));
    }
  }
  return cache;
}
