import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dateOf, fullDay, groupsLabel, listDay, proposedName } from '../../src/ui/sections/more/dates.js';

test('the words of a date', () => {
  const clock = new Date(2026, 11, 24, 21, 10);
  assert.equal(dateOf(clock), '2026-12-24');
  assert.equal(listDay('2026-12-24', clock), 'oggi, gio 24/12');
  assert.equal(listDay('2026-12-31', clock), 'gio 31/12');
  assert.equal(fullDay('2027-01-02'), 'sab 2/1/2027');
  assert.equal(groupsLabel(1), '1 gruppo');
  assert.equal(groupsLabel(0), '0 gruppi');
});

test('the date proposed as a name is one that no evening has', () => {
  assert.equal(proposedName('2026-12-31', []), '31/12');
  assert.equal(proposedName('2026-12-31', ['31/12', '31/12 (2)']), '31/12 (3)');
});
