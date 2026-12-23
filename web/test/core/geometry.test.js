import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bbox, behind, inter, nearest, rdist, touch } from '../../src/core/geometry.js';

test('inter is the overlapping area, zero when apart', () => {
  assert.equal(inter([0, 0, 10, 10], [5, 5, 10, 10]), 25);
  assert.equal(inter([0, 0, 10, 10], [10, 0, 5, 5]), 0);
  assert.equal(inter([0, 0, 10, 10], [20, 20, 5, 5]), 0);
});

test('rdist is the gap between rectangles', () => {
  assert.equal(rdist([0, 0, 10, 10], [15, 0, 5, 5]), 5);
  assert.equal(rdist([0, 0, 10, 10], [13, 14, 5, 5]), 5);
  assert.equal(rdist([0, 0, 10, 10], [5, 5, 5, 5]), 0);
});

test('touch means sharing part of a side without overlapping', () => {
  assert.equal(touch([0, 0, 10, 10], [10, 2, 5, 5]), true);
  assert.equal(touch([0, 0, 10, 10], [2, 10, 5, 5]), true);
  assert.equal(touch([0, 0, 10, 10], [10, 10, 5, 5]), false, 'corners only');
  assert.equal(touch([0, 0, 10, 10], [11, 0, 5, 5]), false);
  assert.equal(touch([0, 0, 10, 10], [5, 5, 5, 5]), false);
});

test('bbox contains all rectangles', () => {
  assert.deepEqual(
    bbox([
      [0, 0, 10, 10],
      [20, 5, 5, 20],
    ]),
    [0, 0, 25, 25],
  );
});

test('behind is the strip on the side away from the table', () => {
  assert.deepEqual(behind([0, 100, 80, 45, 0], 30), [0, 70, 80, 30]);
  assert.deepEqual(behind([0, 100, 80, 45, 2], 30), [0, 145, 80, 30]);
  assert.deepEqual(behind([100, 0, 45, 80, 3], 30), [70, 0, 30, 80]);
  assert.deepEqual(behind([100, 0, 45, 80, 1], 30), [145, 0, 30, 80]);
});

test('nearest gives the shortest segment and its length', () => {
  assert.deepEqual(nearest([0, 0, 10, 10], [20, 0, 10, 10]), [10, 5, 20, 5, 10]);
  assert.deepEqual(nearest([20, 0, 10, 10], [0, 0, 10, 10]), [20, 5, 10, 5, 10]);
  assert.deepEqual(nearest([0, 0, 10, 10], [0, 30, 10, 10]), [5, 10, 5, 30, 20]);
  assert.deepEqual(nearest([0, 30, 10, 10], [0, 0, 10, 10]), [5, 30, 5, 10, 20]);
  assert.deepEqual(nearest([0, 0, 10, 10], [13, 14, 5, 5]), [10, 10, 13, 14, 5]);
});
