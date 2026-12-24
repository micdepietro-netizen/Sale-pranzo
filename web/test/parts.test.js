import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { divide, partOf } from '../tests/parts.mjs';

test('the longest files go to different parts, and the parts are about as long', () => {
  const files = [9, 7, 5, 4, 3, 2].map((size) => ({ name: `f${size}`, size }));
  assert.deepEqual(divide(files, 3), [
    ['f9', 'f2'],
    ['f7', 'f3'],
    ['f5', 'f4'],
  ]);
});

test('every browser test file is in one part only', () => {
  const dir = 'web/tests/e2e';
  const all = [1, 2, 3, 4].flatMap((i) => partOf(dir, i, 4)).map((f) => f.split('/').at(-1));
  assert.deepEqual(
    all.sort(),
    readdirSync(dir)
      .filter((f) => f.endsWith('.test.js'))
      .sort(),
  );
});
