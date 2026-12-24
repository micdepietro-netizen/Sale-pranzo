import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { TIMES, divide, estimate, partOf } from '../tests/parts.mjs';
import { newTimes, timeLine } from '../tests/times.mjs';

test('the longest files go to different lanes, and each part has a long one and a short one', () => {
  const files = [9, 7, 5, 4, 3, 2].map((seconds) => ({ name: `f${seconds}`, seconds }));
  assert.deepEqual(divide(files, 3), [
    ['f9', 'f2'],
    ['f7', 'f3'],
    ['f5', 'f4'],
  ]);
});

test('every browser test file is in one part only', () => {
  const dir = 'web/tests/e2e';
  const all = [1, 2, 3, 4, 5, 6, 7, 8].flatMap((i) => partOf(dir, i, 8)).map((f) => f.split('/').at(-1));
  assert.deepEqual(
    all.sort(),
    readdirSync(dir)
      .filter((f) => f.endsWith('.test.js'))
      .sort(),
  );
});

test('a file with no time counts by its size at the average rate', () => {
  const files = [
    { name: 'a', size: 100 },
    { name: 'b', size: 300 },
    { name: 'new', size: 40 },
  ];
  assert.deepEqual(estimate(files, { a: 30, b: 50 }), [
    { name: 'a', seconds: 30 },
    { name: 'b', seconds: 50 },
    { name: 'new', seconds: 8 },
  ]);
});

test('times.json names only browser test files that exist', () => {
  const names = Object.keys(JSON.parse(readFileSync(TIMES, 'utf8')));
  assert.deepEqual(
    names.filter((name) => !existsSync('web/tests/e2e/' + name)),
    [],
  );
});

test('the times of a run replace the old ones, without the files that are gone', () => {
  const log = `job\t2026Z ${timeLine('a.test.js', 12.6)}\njob\t2026Z ${timeLine('c.test.js', 3)}`;
  const old = { 'a.test.js': 1, 'b.test.js': 2, 'gone.test.js': 9 };
  const times = newTimes(log, old, (name) => name !== 'gone.test.js');
  assert.deepEqual(times, { 'a.test.js': 13, 'b.test.js': 2, 'c.test.js': 3 });
  assert.throws(() => newTimes('nothing here', old, () => true), /no file times/);
});
