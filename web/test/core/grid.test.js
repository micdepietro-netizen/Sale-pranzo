import assert from 'node:assert/strict';
import { test } from 'node:test';
import { G, H, N, W, cells, prefix, sumR } from '../../src/core/grid.js';

test('grid is 5 cm cells over 24 × 16 m', () => {
  assert.equal(G, 5);
  assert.equal(W * G, 2400);
  assert.equal(H * G, 1600);
  assert.equal(N, W * H);
});

test('cells visits the cells whose centre is inside', () => {
  const seen = [];
  cells([0, 0, 10, 5], (c) => seen.push(c));
  assert.deepEqual(seen, [0, 1]);
  const clipped = [];
  cells([-50, -50, 60, 55], (c) => clipped.push(c));
  assert.deepEqual(clipped, [0, 1], 'clipped to the grid');
});

test('sumR counts lit cells and treats outside as full', () => {
  const m = new Uint8Array(N);
  cells([10, 10, 20, 10], (c) => (m[c] = 1));
  const P = prefix(m);
  assert.equal(sumR(P, [0, 0, 100, 100]), 8);
  assert.equal(sumR(P, [10, 10, 5, 5]), 1);
  assert.equal(sumR(P, [50, 50, 10, 10]), 0);
  assert.equal(sumR(P, [-5, 0, 10, 10]), 1e9);
  assert.equal(sumR(P, [2390, 0, 20, 10]), 1e9);
});
