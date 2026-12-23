import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clone } from '../../src/core/clone.js';

test('deep copy of plain data', () => {
  const a = { z: [[1, 2, 3, 4]], n: null, s: 'x' };
  const b = clone(a);
  assert.deepEqual(b, a);
  assert.notEqual(b.z, a.z);
  assert.notEqual(b.z[0], a.z[0]);
});
