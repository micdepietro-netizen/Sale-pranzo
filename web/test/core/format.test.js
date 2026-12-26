import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decimal, eveningMinutes, glued, hhmm, shortDateTime, toMinutes } from '../../src/core/format.js';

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
  assert.equal(glued('Qui alle 21:50 arriva Gallo, in 5.'), 'Qui alle\u00a021:50 arriva Gallo, in\u00a05.');
  assert.equal(glued('fino alle 21:30, 19 gruppi e 1 tavolo'), 'fino alle\u00a021:30, 19\u00a0gruppi e 1\u00a0tavolo');
  assert.equal(glued('Pin 4 mine'), 'Pin 4 mine');
});
