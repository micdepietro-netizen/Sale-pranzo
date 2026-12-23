import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NAMES, generateReservations, seeded } from '../../src/reservations/generate.js';

test('seeded random numbers repeat for the same seed', () => {
  const a = seeded(7);
  const b = seeded(7);
  const xs = Array.from({ length: 5 }, a);
  assert.deepEqual(xs, Array.from({ length: 5 }, b));
  assert.ok(xs.every((x) => x >= 0 && x < 1));
  assert.notDeepEqual(xs, Array.from({ length: 5 }, seeded(8)));
  assert.equal(seeded(0)(), seeded(1)(), 'seed 0 is treated as 1');
});

test('the default evening: 30 groups in two shifts, same every time', () => {
  let id = 1;
  const gen = { n: 30, mode: 'turni', m: [35, 40, 18, 7], seed: 7 };
  const list = generateReservations(gen, () => id++);
  assert.equal(list.length, 30);
  assert.deepEqual(
    list,
    generateReservations(gen, () => list.length + 1).map((r, i) => ({ ...r, id: list[i].id })),
  );
  assert.ok(
    list.every((r, i) => i === 0 || list[i - 1].t <= r.t),
    'sorted by time',
  );
  assert.ok(list.every((r) => r.p >= 2 && r.p <= 16));
  assert.ok(list.every((r) => /^(18|19|20|21|22):\d\d$/.test(r.t)));
  assert.ok(list.every((r) => NAMES.includes(r.n)));
});

test('continuous arrivals and names beyond the list', () => {
  let id = 1;
  const list = generateReservations({ n: 35, mode: 'continuo', m: [0, 0, 0, 1], seed: 3 }, () => id++);
  assert.ok(list.every((r) => r.p >= 9));
  assert.ok(list.some((r) => r.n.endsWith(' 2')));
  assert.ok(list.every((r) => r.t >= '19:15' && r.t <= '22:00'));
  const zero = generateReservations({ n: 2, mode: 'continuo', m: [0, 0, 0, 0], seed: 3 }, () => id++);
  assert.equal(zero.length, 2);
});
