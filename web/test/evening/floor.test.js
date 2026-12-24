// The plan never shows a set-up as done while a group is still at one of its
// tables: no two tables of one name, no module drawn twice.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eveningOf } from '../../src/evening/evening.js';
import { reservationStates } from '../../src/evening/reservations.js';
import { seatedByRoom, seatedOver, tableStates } from '../../src/evening/states.js';
import { interval } from '../../src/evening/timeline.js';
import { modulesOf } from '../../src/tables/shape.js';
import { makeEnv, table } from '../helpers.js';
import { booking, drawn } from './drawn.kit.js';
import { madeEvenings, SIM } from './made.kit.js';

const env = makeEnv();

function assertSound(tables, states, where) {
  const names = states.map((s) => s.name).filter((n) => n !== '?');
  assert.equal(new Set(names).size, names.length, `${where}: ${names}`);
  const drawnModules = states.flatMap((s) => modulesOf(tables[s.i]));
  drawnModules.forEach(([x, y], i) => {
    const twice = drawnModules.slice(i + 1).some(([u, v]) => Math.abs(x - u) < 80 && Math.abs(y - v) < 80);
    assert.ok(!twice, `${where}: module at ${x},${y} drawn twice`);
  });
}

const colombo = booking(1, 'Colombo', '19:30', 100, 4, { arr: 1170 });

test('a table due to slide that is still occupied stays where it is, alone', () => {
  const tables = [table({ x: 1300, y: 200, p: 1, e: 1290 }), table({ x: 1450, y: 200, s: 1290, p: 2 })];
  const reservations = [colombo, booking(2, 'Rossi', '21:45', 90, 4)];
  for (const at of [1310, 1330, 1400]) {
    const got = tableStates(tables, reservations, env, SIM, { at, now: 1310 });
    assert.deepEqual(
      got.map((s) => [s.i, s.state, s.who.name, s.next?.name]),
      // By 23:20 the whole stay of Rossi is over, and nobody is announced.
      [[0, 'late', 'Colombo', at < 1395 ? 'Rossi' : undefined]],
    );
    assert.equal(seatedByRoom(tables, reservations, env, SIM, { at, now: 1310 })[1].seated, 4);
  }
  const rows = reservationStates(reservations, tables, env, SIM, { now: 1330 });
  assert.deepEqual([rows[1].state, rows[0].next.name], ['expected', 'Rossi']);
  // Once Colombo has gone the table is where the plan wants it.
  reservations[0] = { ...colombo, left: 1335 };
  const after = tableStates(tables, reservations, env, SIM, { at: 1340, now: 1340 });
  assert.deepEqual(
    after.map((s) => [s.i, s.who.name]),
    [[1, 'Rossi']],
  );
});

test('a set-up waits as a whole, and so does what comes after it', () => {
  // R2 is to be carried to the end of R1, and later the joined table split again.
  const tables = [
    table({ x: 1100, y: 200, k: 2, e: 1300 }),
    table({ x: 1360, y: 200, p: 1, e: 1300 }),
    table({ x: 1100, y: 200, k: 3, s: 1300, e: 1400, p: 2 }),
    table({ x: 1100, y: 200, s: 1400 }),
    table({ x: 1315, y: 200, k: 2, s: 1400 }),
  ];
  const reservations = [colombo, booking(2, 'Rossi', '21:45', 60, 8)];
  for (const at of [1310, 1420]) {
    const got = tableStates(tables, reservations, env, SIM, { at, now: at });
    assert.deepEqual(
      got.map((s) => s.i),
      [0, 1],
      `at ${at}`,
    );
  }
});

for (const [name, evening] of madeEvenings()) {
  test(`${name}: any group may overstay`, () => {
    const made = evening.env;
    for (const r of evening.reservations) {
      const own = evening.tables.filter((t) => t.p === r.id && t.e !== undefined);
      if (!own.length) continue;
      const reservations = evening.reservations.map((q) => (q === r ? { ...q, arr: interval(q, SIM).from } : q));
      const shared = eveningOf(evening.tables, reservations, made, SIM);
      for (let now = Math.max(...own.map((t) => t.e)); now < 1560; now += 30) {
        for (const at of [now, now + 45]) {
          const got = tableStates(evening.tables, reservations, made, SIM, { at, now, evening: shared });
          assertSound(evening.tables, got, `${name}, ${r.n} at ${at} seen at ${now}`);
        }
      }
    }
  });
}

test('at a later minute a group on time is not late', () => {
  const e = drawn();
  const late = (at) =>
    tableStates(e.tables, e.reservations, e.env, e.sim, { at, now: 1270 })
      .filter((s) => s.state === 'late')
      .map((s) => s.who.name);
  assert.deepEqual(late(1295), ['Colombo']);
  // Ricci, marked arrived and due to leave at 21:45, is not red after that.
  assert.deepEqual(late(1310), ['Colombo']);
});

test('the chart is the people of each minute, from one evening built once', () => {
  const e = drawn();
  const minutes = [1200, 1270, 1300, 1320];
  const evening = eveningOf(e.tables, e.reservations, e.env, e.sim);
  const got = seatedOver(e.tables, e.reservations, e.env, e.sim, { minutes, now: 1270, evening });
  assert.deepEqual(
    got,
    minutes.map((at) => seatedByRoom(e.tables, e.reservations, e.env, e.sim, { at, now: 1270 }).map((r) => r.seated)),
  );
});

// R2, where Colombo still sits, is carried to the end of R1 for Rossi.
function joined(rossi = {}, pressed = false) {
  return {
    reservations: [colombo, booking(2, 'Rossi', '21:45', 90, 8, rossi)],
    tables: [
      table({ x: 1100, y: 200, k: 2, e: 1300 }),
      table({ x: 1360, y: 200, p: 1, e: 1300 }),
      table({ x: 1100, y: 200, k: 3, s: 1300, p: 2, done: pressed }),
    ],
  };
}

for (const [name, evening, state, people] of [
  ['"Fatto" pressed', joined({}, true), 'expected', 0],
  ['the waiting group marked arrived', joined({ arr: 1308 }), 'seated', 8],
]) {
  test(`${name}: the set-up has happened, whatever the other marks say`, () => {
    const { tables, reservations } = evening;
    const minute = { at: 1310, now: 1310 };
    const got = tableStates(tables, reservations, env, SIM, minute);
    assert.deepEqual(
      got.map((s) => s.i),
      [2],
    );
    assert.deepEqual([got[0].who.name, got[0].state], ['Rossi', state]);
    const room = seatedByRoom(tables, reservations, env, SIM, minute)[1];
    assert.equal(room.seated, people);
    assert.ok(room.seats >= room.seated, `${room.seated} su ${room.seats}`);
  });
}
