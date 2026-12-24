// A side passage wider than the gap between chairs: at the gap alone, tables
// stand where nobody can reach them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitGroup } from '../../src/engine/insert.js';
import { Places } from '../../src/engine/place.js';
import { DEFAULT_WORK, solve } from '../../src/engine/plan.js';
import { checkEvening } from '../../src/evening/check.js';
import { DEFAULT_ZONES, SAMPLE_PARTIES } from '../../src/state/defaults.js';
import { fullEvening, largeEvening } from '../evenings.js';
import { makeEnv, table } from '../helpers.js';

const SIM = { open: '19:30', reset: 20 };

const group = (id, p) => ({ id, n: `G${id}`, t: '20:30', d: 120, p, r: '', sh: 'A' });
const SEVENTEEN = SAMPLE_PARTIES.map((p, i) => group(i + 1, p));

function inputFor(reservations, settings) {
  return {
    reservations,
    tables: [],
    env: makeEnv({ zones: DEFAULT_ZONES, ...settings }, reservations),
    sim: SIM,
    limits: { stock: null, maxMoves: 4 },
    work: DEFAULT_WORK,
    seed: 1,
  };
}

/** The people of the best plan, which has no warning. */
function seated(reservations, settings) {
  const input = inputFor(reservations, settings);
  const { best } = solve(input);
  assert.deepEqual(checkEvening(best.tables, reservations, input.env, SIM, input.limits).warnings, []);
  return best.people;
}

for (const [name, reservations, settings, people] of [
  ['everyone of the 17 groups', SEVENTEEN, { seat: 30, side: 35 }, 127],
  ['large groups', largeEvening(1).reservations, { side: 60 }, 66],
  ['large groups, party rules', largeEvening(1).reservations, { party: true, frow: 45, fside: 60 }, 66],
  // Both first plans seat as many: the wider one must be taken on.
  ['an evening whose two first plans are equal', fullEvening(2).reservations, { seat: 30, side: 35 }, 145],
  // Here the wider gap alone seats fewer: the usual one must win.
  ['a side passage only a little wider', fullEvening(1).reservations, { side: 50 }, 146],
]) {
  test(`a wide side passage costs no seats: ${name}`, () => {
    assert.equal(seated(reservations, settings), people);
  });
}

test('the wider start keeps clear of the fixed tables', () => {
  // Two long tables of the restaurant across the Quadrata, nobody on them.
  const tables = [800, 1100].map((y) => table({ x: 1600, y, k: 8, lock: true }));
  const reservations = fullEvening(1).reservations;
  const input = { ...inputFor(reservations, { side: 60 }), tables, work: 600000 };
  const { best } = solve(input);
  assert.deepEqual(checkEvening(best.tables, reservations, input.env, SIM, input.limits).warnings, []);
  // Forgetting them there, the search seats 90.
  assert.ok(best.people >= 110, `${best.people} people`);
});

test('with a side passage no wider than the gap there is no second start', (t) => {
  const swap = t.mock.method(Places.prototype, 'swap');
  seated(fullEvening(1).reservations, {});
  assert.equal(swap.mock.callCount(), 0);
});

test('one more reservation gets a table the wide side passage reaches', () => {
  // The first 16 of the 17 groups, booked one at a time with 30 cm between the chairs.
  const tables = [
    [1532, 780, 1, 1],
    [1732, 780, 4, 1],
    [1532, 980, 4, 0],
    [1927, 980, 3, 1],
    [1237, 150, 2, 1],
    [1517, 150, 2, 0],
    [2172, 780, 1, 0],
    [1752, 150, 1, 1],
    [1952, 150, 4, 1],
    [1417, 345, 1, 0],
    [1572, 350, 4, 1],
    [330, 150, 4, 1],
    [330, 350, 4, 1],
    [1532, 1380, 7, 1],
    [770, 150, 3, 0],
    [2137, 505, 2, 1],
  ].map(([x, y, k, h], i) => table({ x, y, k, h: [1, h], rot: i === 14 ? 1 : 0, p: i + 1 }));
  const reservations = SEVENTEEN.slice(0, 16);
  const input = inputFor(reservations, { seat: 30, side: 35 });
  const out = fitGroup(tables, SEVENTEEN[16], input);
  assert.ok(out.tables, `no room, times ${out.times}`);
  const env = makeEnv({ zones: DEFAULT_ZONES, seat: 30, side: 35 }, SEVENTEEN);
  assert.deepEqual(checkEvening(out.tables, SEVENTEEN, env, SIM, input.limits).warnings, []);
});
