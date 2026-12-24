import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reservationStates } from '../../src/evening/reservations.js';
import { booking, drawn, NOW } from './drawn.kit.js';

const rows = (e, now = NOW, missing) => reservationStates(e.reservations, e.tables, e.env, e.sim, { now, missing });

test('the rows of the drawing at 21:10', () => {
  const e = drawn();
  assert.deepEqual(
    rows(e, NOW, [{ id: 6, why: 'room' }]).map((r) => [r.id, r.state, r.at, r.until, r.tables, r.why]),
    [
      [1, 'late', 1170, 1245, ['R1'], null],
      [2, 'booked', 1310, 1400, ['R1'], null],
      [3, 'seated', 1215, 1305, ['R2'], null],
      [4, 'expected', 1260, 1380, ['Q1'], null],
      [5, 'gone', 1260, 1260, ['S1'], null],
      [6, 'none', 1290, 1380, [], 'room'],
    ],
  );
  assert.deepEqual(rows(e)[0].next, { id: 2, name: 'Gallo', people: 5, at: 1310 });
  assert.equal(rows(e)[1].next, null);
});

test('on another day only the marks are told apart', () => {
  assert.deepEqual(
    rows(drawn(), null).map((r) => r.state),
    ['booked', 'booked', 'booked', 'booked', 'gone', 'none'],
  );
});

test('never marked, a group past its time is gone at the estimated end', () => {
  const e = drawn();
  e.reservations[3] = booking(4, 'Giordano', '19:30', 90, 10);
  const row = rows(e)[3];
  assert.deepEqual([row.state, row.at], ['gone', 1260]);
});

test('an unreadable time is why a group has no table, unless the plan says more', () => {
  const e = drawn();
  e.reservations.push(booking(10, 'Neri', '', 90, 2), booking(11, 'Sala', '', 90, 2));
  e.tables.push({ ...e.tables[5], x: 2000, p: 11 });
  const got = rows(e);
  assert.deepEqual([got[5].why, got[6].why, got[6].state, got[7].state], [null, 'time', 'none', 'booked']);
  assert.deepEqual([got[7].at, got[7].until], [null, null]);
});

test('a group without a table stays so past its time, until it is marked gone', () => {
  const e = drawn();
  e.reservations[5] = booking(6, 'Martini', '19:30', 60, 8);
  assert.equal(rows(e)[5].state, 'none');
  e.reservations[5].left = 1230;
  assert.equal(rows(e)[5].state, 'gone');
});
