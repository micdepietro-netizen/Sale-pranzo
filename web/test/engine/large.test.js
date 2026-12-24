// Evenings of few large groups: the two first plans and when the search stops.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupOf } from '../../src/engine/chains.js';
import { Places } from '../../src/engine/place.js';
import { solve } from '../../src/engine/plan.js';
import { CHECK_COST } from '../../src/engine/prove.js';
import { checkEvening } from '../../src/evening/check.js';
import { QUADRATA, RETTANGOLARE } from '../../src/plan/rooms.js';
import { DEFAULT_ZONES } from '../../src/state/defaults.js';
import { roomOfTable } from '../../src/tables/place.js';
import { inputOf } from '../../tests/bench/cases.mjs';
import { fullEvening, largeEvening } from '../evenings.js';
import { makeEnv } from '../helpers.js';

const SIM = { open: '19:30', reset: 20 };
const group = (id, p) => ({ id, n: `G${id}`, t: '20:30', d: 120, p, r: '', sh: 'A' });

const warnings = (plan, input) => checkEvening(plan.tables, input.reservations, input.env, SIM, input.limits).warnings;

test('with the aisles along the walls a recorded evening of large groups seats 127', () => {
  const input = inputOf({ kind: 'recorded', name: '150 normal' });
  const { best } = solve(input);
  assert.ok(best.people >= 127, `${best.people} people`);
  assert.deepEqual(warnings(best, input), []);
});

test('the second first plan, room by room, seats more of an evening of large groups', () => {
  const { reservations } = largeEvening(109);
  const env = makeEnv({ zones: DEFAULT_ZONES }, reservations);
  const input = { reservations, tables: [], env, sim: SIM, limits: { stock: null, maxMoves: 4 }, seed: 1 };
  const { best } = solve(input);
  assert.ok(best.people >= 133, `${best.people} people`);
  assert.deepEqual(warnings(best, input), []);
});

test('room by room, a group takes more tables of one room before the next room', () => {
  const env = makeEnv();
  const seated = (byRoom) => {
    const places = new Places(env, [], null);
    places.byRoom = byRoom;
    Array.from(places.seat(groupOf(group(1, 50), SIM), 0));
    return places.units[0].tables.map((t) => roomOfTable(t, env.p.merge));
  };
  assert.deepEqual(seated(false), [RETTANGOLARE, RETTANGOLARE]);
  assert.deepEqual(seated(true), [QUADRATA, QUADRATA, QUADRATA]);
});

test('50 people alone in the rows of the Quadrata count as complete', () => {
  const reservations = [{ ...group(1, 50), r: 'Q' }];
  const input = { reservations, tables: [], env: makeEnv(), sim: SIM, limits: { stock: null, maxMoves: 4 }, seed: 1 };
  const { best } = solve(input);
  assert.equal(best.tables.filter((t) => t.p === 1).length, 3);
  assert.ok(best.work < 100000, `work ${best.work}`);
});

test('no check is started that the work left cannot pay', (t) => {
  const { charge } = Places.prototype;
  let over = 0;
  t.mock.method(Places.prototype, 'charge', function (cost) {
    if (cost === CHECK_COST && this.work + cost > this.budget) over++;
    charge.call(this, cost);
  });
  for (const work of [10000, 30000, 70000]) {
    const { reservations } = fullEvening(1);
    const env = makeEnv({ zones: DEFAULT_ZONES }, reservations);
    solve({ reservations, tables: [], env, sim: SIM, limits: { stock: null, maxMoves: 4 }, work, seed: 1 });
  }
  assert.equal(over, 0);
});
