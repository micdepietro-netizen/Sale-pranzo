import assert from 'node:assert/strict';
import { test } from 'node:test';
import { edt, flood } from '../../src/core/distance.js';
import { N, W } from '../../src/core/grid.js';

test('edt is the squared distance to the nearest blocked cell', () => {
  const block = new Uint8Array(N);
  block[10 * W + 10] = 1;
  const d = edt(block);
  assert.equal(d[10 * W + 10], 0);
  assert.equal(d[10 * W + 13], 9);
  assert.equal(d[14 * W + 13], 25);
});

test('edt with two blockers picks the nearer one', () => {
  const block = new Uint8Array(N);
  block[0] = 1;
  block[W - 1] = 1;
  const d = edt(block);
  assert.equal(d[2], 4);
  assert.equal(d[W - 3], 4);
});

test('flood follows passable cells in four directions only', () => {
  const pass = new Uint8Array(N);
  for (let i = 0; i < 5; i++) pass[i] = 1; // a row
  pass[W + 6] = 1; // diagonal to nothing reachable
  const m = flood(pass, [[0]]);
  assert.deepEqual([...m.slice(0, 6)], [1, 1, 1, 1, 1, 0]);
  assert.equal(m[W + 6], 0);
  const blocked = flood(pass, [[W * 2]]);
  assert.equal(
    blocked.reduce((a, b) => a + b, 0),
    0,
    'a blocked start reaches nothing',
  );
});

test('flood goes up and down', () => {
  const pass = new Uint8Array(N);
  pass[W * 5 + 5] = pass[W * 6 + 5] = pass[W * 4 + 5] = 1;
  const m = flood(pass, [[W * 5 + 5]]);
  assert.equal(m[W * 6 + 5] + m[W * 4 + 5], 2);
});
