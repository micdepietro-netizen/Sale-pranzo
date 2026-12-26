// The corrections of Serata that need no page.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tableStates } from '../../src/evening/states.js';
import { table } from '../helpers.js';
import { booking } from './drawn.kit.js';
import { env, listOf, SIM } from './moves.kit.js';

const at = (x, fields = {}) => table({ x, y: 200, ...fields });

test('bug 40: a table counts the people of the reservation, not those it was planned for', () => {
  const tables = [table({ x: 1100, y: 200, k: 2, p: 1, pp: 8 })];
  const [state] = tableStates(tables, [booking(1, 'Rossi', '20:00', 90, 6)], env, SIM, { at: 1220, now: null });
  assert.equal(state.who.people, 6);
  // Divided, the counts of the records stand while they still add up.
  const two = [table({ x: 1100, y: 200, p: 1, pp: 5 }), table({ x: 1400, y: 200, p: 1, pp: 3 })];
  const counts = (p) =>
    tableStates(two, [booking(1, 'Rossi', '20:00', 90, p)], env, SIM, { at: 1220, now: null }).map((s) => s.who.people);
  assert.deepEqual(counts(8), [5, 3]);
  assert.deepEqual(counts(6), [3, 3]);
});

test('bug 41: "Fatto" before its time names who still sits at the tables to move', () => {
  const reservations = [booking(2, 'Colombo', '20:45', 90, 4, { arr: 1245 })];
  const tables = [at(1100, { k: 2, e: 1300 }), at(1360, { p: 2, e: 1300 }), at(1100, { k: 3, s: 1300 })];
  const [entry] = listOf(tables, reservations, 1270);
  assert.deepEqual(
    entry.occupied.map((o) => o.name),
    ['Colombo'],
  );
});

test('bug 42: a set-up that makes no table is not a move to mark as done', () => {
  const tables = [at(1100, { e: 1300 }), at(1600)];
  assert.deepEqual(
    listOf(tables, [], 1270).map((e) => e.kind),
    ['setup'],
  );
});

test('bug 64: "Fatto" early also names who is still awaited at the tables to move', () => {
  const reservations = [booking(2, 'Neri', '21:30', 5, 4)];
  const tables = [at(1100, { k: 2, e: 1300 }), at(1360, { p: 2, e: 1300 }), at(1100, { k: 3, s: 1300 })];
  const [entry] = listOf(tables, reservations, 1270);
  assert.deepEqual(entry.occupied, []);
  assert.equal(entry.coming, 'Al tavolo R2 è atteso Neri alle 21:30.');
  const [arrived] = listOf(tables, [{ ...reservations[0], arr: 1270 }], 1270);
  assert.equal(arrived.coming, undefined);
});

test('bug 78: "Fatto" pressed late does not name a group that came after the minute of the move', () => {
  const reservations = [booking(2, 'Neri', '22:00', 90, 4, { arr: 1320 })];
  const tables = [
    at(1100, { k: 2, e: 1300 }),
    at(1360, { e: 1300 }),
    at(1100, { k: 3, s: 1300 }),
    // Set up where the table taken away stood, for who comes later.
    at(1360, { s: 1315, p: 2 }),
  ];
  const [entry] = listOf(tables, reservations, 1350);
  assert.equal(entry.at, 1300);
  assert.deepEqual(entry.occupied, []);
  assert.deepEqual(entry.occupied, []);
});

test('a group late given its table after its time is still awaited there', () => {
  const reservations = [booking(2, 'Neri', '21:00', 90, 4)];
  const tables = [
    at(1100, { k: 2, e: 1300 }),
    at(1360, { e: 1265 }),
    at(1360, { p: 2, s: 1265, e: 1300 }),
    at(1100, { k: 3, s: 1300 }),
  ];
  const entry = listOf(tables, reservations, 1270).find((e) => e.at === 1300);
  assert.equal(entry.coming, 'Al tavolo R2 è atteso Neri alle 21:00.');
});

test('a group whose table begins after a move is not awaited at the tables of that move', () => {
  const reservations = [booking(2, 'Neri', '21:00', 90, 4)];
  const tables = [
    at(1100, { k: 2, e: 1300 }),
    at(1360, { e: 1300 }),
    at(1100, { k: 3, s: 1300, e: 1320 }),
    at(1100, { k: 3, p: 2, s: 1320 }),
  ];
  const entry = listOf(tables, reservations, 1270).find((e) => e.at === 1300);
  assert.equal(entry.coming, undefined);
});
