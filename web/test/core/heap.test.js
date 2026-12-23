import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MinHeap } from '../../src/core/heap.js';

test('pops in key order', () => {
  const h = new MinHeap();
  for (const [k, v] of [
    [5, 'e'],
    [1, 'a'],
    [3, 'c'],
    [2, 'b'],
    [4, 'd'],
    [0, 'z'],
  ])
    h.push(k, v);
  const out = [];
  while (h.size) out.push(h.pop()[1]);
  assert.deepEqual(out, ['z', 'a', 'b', 'c', 'd', 'e']);
});

test('single element', () => {
  const h = new MinHeap();
  h.push(7, 'x');
  assert.deepEqual(h.pop(), [7, 'x']);
  assert.equal(h.size, 0);
});
