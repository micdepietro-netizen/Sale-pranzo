import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stateNote } from '../../src/ui/sections/bookings/states.js';

const row = (state, more) => ({ state, at: 1170, until: 1245, why: null, ...more });

test('the words of a row follow the state of the group', () => {
  for (const [state, note] of [
    ['seated', 'seduto, fino alle 20:45'],
    ['expected', 'atteso alle 19:30'],
    ['gone', 'andato via alle 19:30'],
    ['late', 'doveva liberare alle 20:45'],
    ['booked', 'fino alle 20:45'],
    ['none', 'senza tavolo'],
  ]) {
    assert.equal(stateNote(row(state)), note);
  }
  assert.equal(stateNote(row('none'), true), 'Senza tavolo, tutto pieno');
  assert.equal(stateNote(row('none', { why: 'time' })), 'senza tavolo, orario non valido');
  assert.equal(stateNote(row('booked', { at: null })), 'orario non valido');
});
