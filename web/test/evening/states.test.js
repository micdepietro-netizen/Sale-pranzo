import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eveningOf } from '../../src/evening/evening.js';
import { chartSpan, seatedByRoom, tableStates } from '../../src/evening/states.js';
import { geometry } from '../../src/tables/geom.js';
import { makeEnv, table } from '../helpers.js';
import { booking, drawn, NOW } from './drawn.kit.js';

const states = (e, at, now = NOW) => tableStates(e.tables, e.reservations, e.env, e.sim, { at, now });
const byName = (list) => Object.fromEntries(list.map((s) => [s.name, s]));
const gallo = { id: 2, name: 'Gallo', people: 5, at: 1310 };

test('at the present minute: late, seated, expected, reset and free', () => {
  const got = byName(states(drawn(), NOW));
  assert.deepEqual(Object.keys(got).sort(), ['Q1', 'R1', 'R2', 'R3', 'S1']);
  assert.deepEqual(got.R1, {
    i: 1,
    name: 'R1',
    state: 'late',
    who: { id: 1, name: 'Colombo', people: 6 },
    from: 1170,
    until: 1245,
    marked: true,
    next: gallo,
  });
  assert.equal(got.R2.state, 'seated');
  assert.equal(got.R2.until, 1305);
  assert.equal(got.Q1.state, 'expected');
  assert.equal(got.Q1.from, 1260);
  assert.equal(got.S1.state, 'reset');
  assert.equal(got.S1.until, 1280);
  assert.deepEqual([got.R3.state, got.R3.who, got.R3.next], ['free', null, null]);
});

test('at another minute the estimate decides, corrected by the marks', () => {
  const later = byName(states(drawn(), 1295)); // 21:35
  // Colombo holds the table until marked gone, Ferrari has gone.
  assert.deepEqual([later.R1.state, later.R1.who.name, later.R1.next], ['late', 'Colombo', gallo]);
  assert.equal(later.S1.state, 'free');
  assert.equal(later.Q1.state, 'seated');
  assert.deepEqual([later.R2.state, later.R2.who.name], ['seated', 'Ricci']);
  const before = byName(states(drawn(), 1255)); // 20:55, past
  assert.deepEqual([before.R1.state, before.R1.who.name], ['late', 'Colombo']);
  assert.deepEqual([before.Q1.state, before.Q1.next.name], ['free', 'Giordano']);
  assert.deepEqual([before.S1.state, before.S1.who.name], ['seated', 'Ferrari']);
});

test('on another day nobody is late or expected', () => {
  const got = byName(states(drawn(), NOW, null));
  assert.equal(got.R1.state, 'free');
  assert.equal(got.Q1.state, 'seated');
});

test('a group never marked follows the clock once its time is over', () => {
  const e = drawn();
  e.reservations[3] = booking(4, 'Giordano', '19:30', 90, 10);
  assert.equal(byName(states(e, 1265)).Q1.state, 'reset');
  assert.equal(byName(states(e, 1280, 1280)).Q1.state, 'free');
});

test('a group that sat down where a late one was never marked gone wins', () => {
  const e = drawn();
  e.reservations[1].arr = 1268;
  const got = byName(states(e, NOW)).R1;
  assert.deepEqual([got.state, got.who.name], ['seated', 'Gallo']);
});

test('the next use of a joined table is seen from the part that stays', () => {
  const e = drawn();
  e.reservations = [booking(7, 'Rossi', '21:45', 90, 8), booking(8, ' ', 'x', 90, 2)];
  e.tables = [
    table({ x: 1400, y: 200, e: 1300 }),
    table({ x: 1600, y: 200, e: 1300, p: 8 }),
    table({ x: 1400, y: 200, k: 2, s: 1300, p: 7, pp: 8 }),
  ];
  const got = byName(states(e, NOW));
  assert.deepEqual(got.R1.next, { id: 7, name: 'Rossi', people: 8, at: 1305 });
  assert.equal(got.R2.next, null);
});

test('people seated by room, out of the seats of the room then', () => {
  const e = drawn();
  const seats = (at) =>
    [0, 1, 2].map((room) =>
      geometry(
        e.tables.filter((t) => (t.s ?? -Infinity) <= at && at < (t.e ?? Infinity)),
        e.env,
      )
        .filter((g) => g.r === room)
        .reduce((sum, g) => sum + g.n, 0),
    );
  const got = seatedByRoom(e.tables, e.reservations, e.env, e.sim, { at: NOW, now: NOW });
  assert.deepEqual(
    got.map((r) => r.seated),
    [0, 11, 0],
  );
  assert.deepEqual(
    got.map((r) => r.seats),
    seats(NOW),
  );
  const later = seatedByRoom(e.tables, e.reservations, e.env, e.sim, { at: 1320, now: NOW });
  assert.deepEqual(
    later.map((r) => r.seated),
    [0, 6, 10],
  );
});

test('a divided group counts where its people sit', () => {
  const e = drawn();
  e.reservations = [booking(9, 'Villa', '20:00', 90, 9)];
  e.tables = [table({ x: 200, y: 200, k: 2, p: 9, pp: 5 }), table({ x: 1100, y: 200, k: 2, p: 9, pp: 4 })];
  const count = () => seatedByRoom(e.tables, e.reservations, e.env, e.sim, { at: 1210, now: null });
  assert.deepEqual(
    count().map((r) => r.seated),
    [5, 4, 0],
  );
  for (const t of e.tables) delete t.pp;
  assert.deepEqual(
    count().map((r) => r.seated),
    [5, 4, 0],
  );
});

test('the chart ends at the closing time, or when the last group at a table goes away', () => {
  const sim = { open: '19:30', close: '23:30', reset: 20 };
  const early = { id: 1, n: 'Rossi', t: '19:30', d: 90, p: 4 };
  const late = { id: 2, n: 'Neri', t: '22:15', d: 120, p: 4 };
  const span = (res, now = null, times = sim) => {
    const tables = [table({ x: 1100, y: 200, p: 1 }), table({ x: 1400, y: 200, p: 2 })];
    return chartSpan(eveningOf(tables, res, makeEnv({}, res), times), times, now);
  };
  const end = (...args) => span(...args).to;
  assert.equal(end([early, late]), 24 * 60 + 15);
  assert.equal(end([early]), 1410);
  assert.equal(end([]), 1410);
  assert.equal(end([early], null, { ...sim, close: '00:30' }), 1470);
  // A group without a table is not in the chart.
  assert.equal(end([early, { ...late, id: 3 }]), 1410);
  // Arrived and not marked gone: still there. With everybody gone the chart does not go on.
  assert.equal(end([{ ...early, arr: 1170 }], 1430), 1430);
  assert.equal(end([{ ...early, arr: 1170, left: 1260 }], 1430), 1410);
  // An hour at least.
  assert.equal(end([], null, { ...sim, close: '19:45' }), 1230);
  // A wrong duration: a day at most, and whole minutes.
  assert.equal(end([{ ...early, d: 1e9 }]), 1170 + 1440);
  assert.equal(end([{ ...early, d: 'abc' }]), 1410);
  assert.equal(end([{ ...early, d: Infinity }, late]), 24 * 60 + 15);
  assert.equal(end([{ ...early, d: Infinity }]), 1410);
  assert.equal(end([{ ...late, d: 100.4 }]), 1436);
  // It starts at the opening, or on the half hour of who came before.
  assert.equal(span([]).from, 1170);
  assert.equal(span([early]).from, 1170);
  assert.equal(span([{ ...early, t: '19:00' }]).from, 1140);
  assert.equal(span([{ ...early, arr: 1155 }]).from, 1140);
  assert.equal(span([{ ...early, arr: NaN }, late]).from, 1170);
});
