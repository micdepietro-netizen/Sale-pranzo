import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nowOf } from '../../src/evening/clock.js';

const clock = (y, m, d, h, min) => new Date(y, m - 1, d, h, min);
const now = (date, ...at) => nowOf(date, '19:30', clock(...at));

test('the minute on the day of the evening', () => {
  assert.equal(now('2026-12-24', 2026, 12, 24, 21, 10), 1270);
  assert.equal(now('2026-12-24', 2026, 12, 24, 10, 0), 600);
});

test('after midnight it is still the evening before, until six', () => {
  assert.equal(now('2026-12-24', 2026, 12, 25, 0, 15), 1455);
  assert.equal(now('2026-12-24', 2026, 12, 25, 5, 59), 1799);
  assert.equal(now('2026-12-24', 2026, 12, 25, 6, 0), null);
  assert.equal(now('2026-12-24', 2026, 12, 24, 0, 15), null);
});

test('the night goes over the end of a month and of a year', () => {
  assert.equal(now('2026-12-31', 2027, 1, 1, 1, 0), 1500);
  assert.equal(now('2027-02-28', 2027, 3, 1, 1, 0), 1500);
  assert.equal(now('2028-02-28', 2028, 2, 29, 1, 0), 1500);
  assert.equal(now('2028-02-29', 2028, 3, 1, 1, 0), 1500);
  assert.equal(now('2100-02-28', 2100, 3, 1, 1, 0), 1500);
});

test('another day, or no date, is not now', () => {
  assert.equal(now('2026-12-24', 2026, 12, 26, 1, 0), null);
  assert.equal(now('2026-12-24', 2026, 12, 23, 21, 0), null);
  assert.equal(now(undefined, 2026, 12, 24, 21, 0), null);
  assert.equal(now('', 2026, 12, 24, 21, 0), null);
});

test('an evening that opens before six keeps its own day', () => {
  assert.equal(nowOf('2026-12-24', '01:00', clock(2026, 12, 24, 2, 0)), 120);
  assert.equal(nowOf('2026-12-24', '01:00', clock(2026, 12, 25, 2, 0)), null);
});

test('with an empty opening time nothing after midnight belongs to the day before', () => {
  assert.equal(nowOf('2026-12-24', '', clock(2026, 12, 24, 21, 0)), 1260);
  assert.equal(nowOf('2026-12-24', '', clock(2026, 12, 25, 1, 0)), null);
});
