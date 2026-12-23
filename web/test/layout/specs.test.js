import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lexLess, orientations, split, tableSpecs } from '../../src/layout/specs.js';

const opts = { chair: 45, comfort: 'compatto' };

test('split divides people as evenly as possible', () => {
  assert.deepEqual(split(10, 3), [4, 3, 3]);
  assert.deepEqual(split(40, 2), [20, 20]);
  assert.deepEqual(split(7, 1), [7]);
});

test('lexLess compares scores in order', () => {
  assert.equal(lexLess([1, 2], [1, 3]), true);
  assert.equal(lexLess([2, 0], [1, 9]), false);
  assert.equal(lexLess([1, 2], [1, 2]), false);
});

test('fewest modules first: 6 people fit 2 modules with heads', () => {
  const [best] = tableSpecs({ p: 6, sh: 'A' }, opts);
  assert.deepEqual(best, { sh: 'I', k: 2, a: 0, h: [1, 1], in: 1 });
});

test('without heads ("comodo" or cap=no) 6 people need 3 modules', () => {
  assert.deepEqual(tableSpecs({ p: 6, sh: 'A' }, { ...opts, comfort: 'comodo' })[0], {
    sh: 'I',
    k: 3,
    a: 0,
    h: [0, 0],
    in: 1,
  });
  assert.deepEqual(tableSpecs({ p: 6, sh: 'I', cap: 'no' }, opts)[0], { sh: 'I', k: 3, a: 0, h: [0, 0], in: 1 });
  assert.deepEqual(tableSpecs({ p: 6, sh: 'I', cap: 'si' }, opts)[0], { sh: 'I', k: 2, a: 0, h: [1, 1], in: 1 });
});

test('requested shapes are respected', () => {
  assert.ok(tableSpecs({ p: 24, sh: 'L' }, opts).every((s) => s.sh === 'L'));
  assert.ok(tableSpecs({ p: 24, sh: 'U' }, opts).every((s) => s.sh === 'U'));
  const auto = tableSpecs({ p: 24, sh: 'A' }, opts);
  assert.deepEqual([...new Set(auto.map((s) => s.sh))].sort(), ['I', 'L', 'U']);
});

test('too many people for one table falls back to a long line', () => {
  assert.deepEqual(tableSpecs({ p: 200, sh: 'I' }, opts), [{ sh: 'I', k: 100, a: 0, h: [0, 0], in: 1 }]);
});

test('results are cached and must not be changed', () => {
  assert.equal(tableSpecs({ p: 9, sh: 'A' }, opts), tableSpecs({ p: 9, sh: 'A' }, opts));
});

test('orientations to try for each shape', () => {
  assert.deepEqual(orientations({ sh: 'I', k: 1 }), [[0, 0]]);
  assert.equal(orientations({ sh: 'I', k: 3 }).length, 2);
  assert.equal(orientations({ sh: 'L', k: 3 }).length, 8);
  assert.equal(orientations({ sh: 'U', k: 3 }).length, 4);
});
