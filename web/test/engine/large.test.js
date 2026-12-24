// Evenings of few large groups: the two first plans and when the search stops.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupOf } from '../../src/engine/chains.js';
import { LARGE_MEAN, LEAN, WALL_LEAN, leanFor } from '../../src/engine/lean.js';
import { Places } from '../../src/engine/place.js';
import { solve } from '../../src/engine/plan.js';
import { seeded } from '../../src/reservations/generate.js';
import { scoreOf, single } from '../../src/engine/unit.js';
import { CHECK_COST } from '../../src/engine/prove.js';
import { checkEvening } from '../../src/evening/check.js';
import { QUADRATA, RETTANGOLARE } from '../../src/plan/rooms.js';
import { DEFAULT_ZONES } from '../../src/state/defaults.js';
import { roomOfTable } from '../../src/tables/place.js';
import { inputOf } from '../../tests/bench/cases.mjs';
import { fullEvening, largeEvening } from '../evenings.js';
import { makeEnv, table } from '../helpers.js';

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
    const places = new Places(env, [], null, [], WALL_LEAN);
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

test('the aisles run along the walls only from 8 people a group up', () => {
  const groups = (...sizes) => sizes.map((p) => ({ p }));
  assert.deepEqual([LARGE_MEAN, LEAN, WALL_LEAN], [8, 4, 0]);
  assert.equal(leanFor(groups(6, 10)), WALL_LEAN);
  assert.equal(leanFor(groups(6, 9)), LEAN);
  assert.equal(leanFor([]), LEAN);
});

/** Everyone there at 20:30, in the zones of the restaurant; returns the people seated by a valid plan. */
function seatedAtOnce(reservations) {
  const env = makeEnv({ zones: DEFAULT_ZONES }, reservations);
  const input = { reservations, tables: [], env, sim: SIM, limits: { stock: null, maxMoves: 4 }, seed: 1 };
  const { best } = solve(input);
  assert.deepEqual(warnings(best, input), []);
  return best.people;
}

test('a full evening of small groups is seated with the aisles kept from the walls', () => {
  const { reservations } = fullEvening(42);
  assert.equal(
    seatedAtOnce(reservations),
    reservations.reduce((s, r) => s + r.p, 0),
  );
});

test('an evening of groups of 8 to 14 needs the aisles along the walls', () => {
  const rnd = seeded(7);
  const reservations = Array.from({ length: 14 }, (_, i) => group(i + 1, 8 + Math.floor(rnd() * 7)));
  const people = seatedAtOnce(reservations);
  assert.ok(people >= 149, `${people} people`);
});

test('with the doors open the Rettangolare is not one of the rows of the Quadrata', () => {
  const { p } = makeEnv({ doors: true });
  const divided = (x, y) => {
    const tables = [0, 1, 2].map((i) => table({ x, y: y + i * 140, k: 8 }));
    return scoreOf([{ chain: single({ id: 1, p: 50, tv: 1 }), tables }], p)[1];
  };
  // 50 people: two tables would do in the Rettangolare, the rows of the Quadrata need three.
  assert.deepEqual([divided(1100, 100), divided(1550, 800)], [1, 0]);
});
