import assert from 'node:assert/strict';
import { test } from 'node:test';
import { longestRun, outline } from '../../src/ui/plan/outline.js';
import { modulesOf } from '../../src/tables/shape.js';

const at = (sh, k, a, rot = 0) => modulesOf({ x: 0, y: 0, sh, k, a, rot, mir: 0 });

test('one outline with rounded corners around an L', () => {
  const path = outline(at('L', 2, 1), 10);
  assert.equal(path.match(/M/g).length, 1);
  assert.equal(path.match(/Q/g).length, 6);
});

test('the label goes on the longest side, also when it is the arm', () => {
  assert.equal(longestRun(at('I', 1, 0)).length, 1);
  assert.equal(longestRun(at('I', 4, 0, 1)).length, 4);
  assert.deepEqual(longestRun(at('L', 2, 3)), [
    [80, 0],
    [80, 80],
    [80, 160],
    [80, 240],
  ]);
});
