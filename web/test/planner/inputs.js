// Evenings as the client takes them, and the engine called directly on the same
// data. work is small: the tests compare, they do not look for good plans.
import { fitGroup } from '../../src/engine/insert.js';
import { planEvening } from '../../src/engine/plan.js';
import { DEFAULT_SPACING } from '../../src/state/defaults.js';
import { fullEvening, joinEvening, largeEvening, reuseEvening, tightEvening } from '../evenings.js';
import { makeEnv } from '../helpers.js';

export function inputOf({ reservations, stock = null }, more = {}) {
  return {
    reservations,
    tables: [],
    settings: { ...DEFAULT_SPACING },
    zones: [],
    sim: { open: '19:30', reset: 20, order: 'QRS' },
    limits: { stock, maxMoves: null },
    work: 20000,
    seed: 1,
    ...more,
  };
}

/** Twelve evenings of every kind, one with the doors closed and the small rooms joined. */
export const evenings = () => [
  ...[1, 2].map((s) => inputOf(fullEvening(s))),
  ...[1, 2].map((s) => inputOf(reuseEvening(s))),
  ...[1, 2, 3].map((s) => inputOf(tightEvening(s))),
  ...[1, 2].map((s) => inputOf(largeEvening(s))),
  ...[1, 2].map((s) => inputOf(joinEvening(s))),
  inputOf(tightEvening(4), { settings: { ...DEFAULT_SPACING, doors: false, merge: true } }),
];

const engineInput = (input) => ({
  ...input,
  env: { ...makeEnv({ ...input.settings, zones: input.zones }, input.reservations), order: input.sim.order },
});

/** Every plan planEvening yields, and the one it returns. */
export function direct(input) {
  const run = planEvening(engineInput(input));
  const plans = [];
  for (;;) {
    const { value, done } = run.next();
    if (done) return { plans, last: value };
    if (value) plans.push(value);
  }
}

/** A question about one more group of p people at t, on the given tables. */
export const question = (input, tables, p = 4, t = '20:30') => ({
  ...input,
  tables,
  reservation: { id: 999, n: 'New', p, t, d: 90, r: '', sh: 'A' },
});

/** The first answer: the other times are a second question. */
export const directFit = (input) => ({ ...fitGroup(input.tables, input.reservation, engineInput(input)), times: [] });
