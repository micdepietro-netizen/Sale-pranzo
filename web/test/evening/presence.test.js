// Who is really at a table when the marks and the plan do not agree.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EXPECTED_WAIT } from '../../src/evening/groups.js';
import { movesList } from '../../src/evening/movelist.js';
import { reservationStates } from '../../src/evening/reservations.js';
import { seatedByRoom, tableStates } from '../../src/evening/states.js';
import { makeEnv, table } from '../helpers.js';
import { booking, drawn, NOW } from './drawn.kit.js';
import { SIM } from './made.kit.js';

const env = makeEnv();
const states = (e, at, now = at, moves) => tableStates(e.tables, e.reservations, env, SIM, { at, now, moves });
const named = (list) => Object.fromEntries(list.map((s) => [s.name, s]));
const rooms = (e, at, now = at) => seatedByRoom(e.tables, e.reservations, env, SIM, { at, now });
const seated = (e, at, now) => rooms(e, at, now).map((r) => r.seated);
const rows = (e, now, moves) => reservationStates(e.reservations, e.tables, env, SIM, { now, moves });

test('a due group not marked is expected for a quarter of an hour, then seated by the clock', () => {
  assert.equal(EXPECTED_WAIT, 15);
  const state = (now) => [rows(drawn(), now)[3].state, named(states(drawn(), now)).Q1.state];
  assert.deepEqual(state(1274), ['expected', 'expected']);
  assert.deepEqual(state(1275), ['seated', 'seated']);
  assert.deepEqual(state(1276), ['seated', 'seated']);
  const got = named(states(drawn(), 1276)).Q1;
  assert.deepEqual([got.marked, rows(drawn(), 1276)[3].marked], [false, false]);
});

test('the next group stays expected while a late one holds its table', () => {
  const e = drawn();
  assert.equal(rows(e, 1340)[1].state, 'expected');
  assert.deepEqual([named(states(e, 1340)).R1.who.name, seated(e, 1340)], ['Colombo', [0, 11, 10]]);
  assert.equal(rows(e, 1340)[0].next.name, 'Gallo');
});

test('a group that forgot to be marked gone is not counted with the next one', () => {
  const e = drawn();
  e.reservations[1].arr = 1310;
  // Gallo and Ricci, who is late too.
  assert.deepEqual(seated(e, 1315), [0, 10, 10]);
});

// Colombo stays at R2, which is due to be carried to the end of R1 for Rossi.
function carried() {
  return {
    reservations: [booking(1, 'Colombo', '19:30', 100, 4, { arr: 1170 }), booking(2, 'Rossi', '21:45', 90, 8)],
    tables: [
      table({ x: 1100, y: 200, k: 2, e: 1300 }),
      table({ x: 1360, y: 200, p: 1, e: 1300 }),
      table({ x: 1100, y: 200, k: 3, s: 1300, p: 2 }),
      table({ x: 1800, y: 200, lock: true }),
    ],
  };
}
const MOVES = [{ at: 1300, from: [1360, 200], to: [1260, 200] }];

test('a group still at a table due to be carried away stays on the plan', () => {
  const e = carried();
  const got = named(states(e, 1310, 1310, MOVES)).R2;
  assert.deepEqual([got.i, got.state, got.who.name, got.next.name], [1, 'late', 'Colombo', 'Rossi']);
  assert.equal(named(states(e, 1310)).R2.next.name, 'Rossi');
  assert.equal(rows(e, 1310, MOVES)[0].next.name, 'Rossi');
  const room = rooms(e, 1310)[1];
  assert.equal(room.seated, 4);
  assert.ok(room.seats >= room.seated);
});

test('a move whose table is still taken says so', () => {
  const e = carried();
  const entry = (now) => movesList(e.tables, e.reservations, env, SIM, { now, moves: MOVES })[1];
  assert.deepEqual(entry(1310).occupied, [{ table: 'R2', id: 1, name: 'Colombo' }]);
  assert.deepEqual(
    entry(1310).occupied.map(({ table, name }) => [table, name]),
    [['R2', 'Colombo']],
  );
  // Also before its time: "Fatto" would say they have gone.
  assert.deepEqual(entry(1240).occupied, entry(1310).occupied);
});

test('a no-show marked gone before its time frees the table at once', () => {
  const e = {
    reservations: [booking(1, 'Neri', '21:00', 90, 4, { left: 1240 })],
    tables: [table({ x: 1100, y: 200, p: 1 })],
  };
  for (const now of [1240, 1262]) {
    assert.equal(states(e, now)[0].state, 'free');
    assert.deepEqual([rows(e, now)[0].state, rows(e, now)[0].at], ['gone', 1240]);
  }
});

test('a divided group without a count for each table is shared out the same way everywhere', () => {
  const e = {
    reservations: [booking(1, 'Villa', '20:00', 90, 9, { arr: 1200 })],
    tables: [table({ x: 1100, y: 200, k: 2, p: 1 }), table({ x: 1500, y: 200, k: 2, p: 1 })],
  };
  assert.deepEqual(
    states(e, NOW - 60).map((s) => s.who.people),
    [5, 4],
  );
  assert.deepEqual(seated(e, NOW - 60), [0, 9, 0]);
});
