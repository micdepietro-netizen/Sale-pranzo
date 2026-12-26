import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decimal, eveningMinutes, hhmm, shortDateTime, toMinutes, unbroken } from '../../src/core/format.js';

test('time conversions', () => {
  assert.equal(toMinutes('20:30'), 1230);
  assert.equal(toMinutes('7'), 420);
  assert.equal(hhmm(1230), '20:30');
  assert.equal(hhmm(1450), '00:10', 'after midnight');
  assert.equal(hhmm(599.6), '10:00');
});

test('shortDateTime', () => {
  assert.equal(shortDateTime(0), '');
  assert.equal(shortDateTime(new Date(2026, 11, 20, 16, 8).getTime()), '20/12 16:08');
});

test('decimal uses a comma', () => {
  assert.equal(decimal(39.2512, 2), '39,25');
});

test('an hour before six belongs to the night after an evening opening', () => {
  const open = toMinutes('19:30');
  assert.equal(eveningMinutes('00:00', open), 1440);
  assert.equal(eveningMinutes('05:59', open), 1799);
  assert.equal(eveningMinutes('06:00', open), 360);
  assert.equal(eveningMinutes('23:59', open), 1439);
  assert.equal(eveningMinutes('00:30', toMinutes('06:00')), 1470);
  assert.equal(eveningMinutes('00:30', toMinutes('05:59')), 30);
  assert.equal(eveningMinutes('01:00', toMinutes('00:30')), 60);
});

test('a number or a time is not left alone on its line', () => {
  const pieces = (text) => unbroken(text).filter((_, i) => i % 2);
  assert.deepEqual(pieces('Qui alle 21:50 arriva Gallo, in 5.'), ['alle 21:50', 'in 5']);
  assert.deepEqual(pieces('fino alle 21:30, 19 gruppi e 1 tavolo'), ['alle 21:30', '19 gruppi', '1 tavolo']);
  assert.deepEqual(pieces('Pin 4 mine'), []);
  assert.equal(unbroken('alle 21:50, ok').join(''), 'alle 21:50, ok');
});
