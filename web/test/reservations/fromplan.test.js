import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reservationsFromPlan } from '../../src/reservations/fromplan.js';
import { geometry } from '../../src/tables/geom.js';
import { makeEnv, table } from '../helpers.js';

test('one reservation per table, grouped tables keep their reservation', () => {
  const env = makeEnv();
  const tables = [
    table({ x: 400, y: 300, k: 2 }),
    table({ x: 1600, y: 800, p: 5, h: [0, 0] }),
    table({ x: 1900, y: 800, p: 5, h: [1, 0] }),
  ];
  const previous = [{ id: 5, n: 'Rossi', t: '21:00', p: 7, d: 150 }];
  let id = 20;
  const list = reservationsFromPlan(tables, geometry(tables, env), previous, () => id++);
  assert.deepEqual(list, [
    { id: 20, n: 'Tavolo S1', t: '20:30', p: 6, d: 150, r: 'S', sh: 'I', cap: 'si', tv: 1 },
    { id: 5, n: 'Rossi', t: '21:00', p: 7, d: 150, r: 'Q', sh: 'I', cap: 'no', tv: 2 },
  ]);
  assert.equal(tables[0].p, 20);
});

test('a table outside the rooms gets no room', () => {
  const env = makeEnv();
  const tables = [table({ x: 10, y: 10 })];
  const [r] = reservationsFromPlan(tables, geometry(tables, env), [], () => 1);
  assert.equal(r.r, '');
});
