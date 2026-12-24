// The corrections of Serata that need no page.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tableStates } from '../../src/evening/states.js';
import { table } from '../helpers.js';
import { booking } from './drawn.kit.js';
import { env, SIM } from './moves.kit.js';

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
