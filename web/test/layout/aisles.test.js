import assert from 'node:assert/strict';
import { test } from 'node:test';
import { W } from '../../src/core/grid.js';
import { reserveAisles } from '../../src/layout/aisles.js';
import { makeEnv } from '../helpers.js';

const at = (x, y) => Math.round(y / 5) * W + Math.round(x / 5);

test('the aisle from the Rettangolare entrance to the Saletta opening is reserved', () => {
  const r = reserveAisles(makeEnv(), 0);
  assert.equal(r[at(1300, 600)], 1, 'inside the entrance');
  assert.equal(r[at(1010, 295)], 1, 'at the opening');
  assert.equal(r[at(1400, 1000)], 1, 'Quadrata entrance');
  assert.equal(r[at(2200, 200)], 0, 'far corner of Rettangolare');
  assert.equal(r[at(1800, 1300)], 0, 'middle of Quadrata');
});

test('leaning away from walls moves the aisle but keeps both ends', () => {
  const a = reserveAisles(makeEnv(), 0);
  const b = reserveAisles(makeEnv(), 4);
  assert.notDeepEqual(a, b);
  assert.equal(b[at(1010, 295)], 1);
});

test('without a wide enough passage only the entrances are reserved', () => {
  const r = reserveAisles(makeEnv({ main: 400 }), 0);
  assert.equal(r[at(1010, 295)], 0);
  assert.equal(r[at(1300, 700)], 1);
});
