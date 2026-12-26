import assert from 'node:assert/strict';
import { test } from 'node:test';
import { momentText } from '../../src/ui/plan/labels.js';
import { eveningData, halfHours, momentAt, numbers } from '../../src/ui/sections/evening/data.js';

const at = (h, m = 0) => h * 60 + m;
const OPEN = at(20);
const length = 121;

/** Minute by minute values, from a function of the minute. */
const minutes = (f) => Array.from({ length }, (_, i) => f(OPEN + i));

const res = [
  { id: 1, n: 'Rossi', p: 4, t: '20:00' },
  { id: 2, n: 'Ricci', p: 13, t: '20:30' },
  { id: 3, n: 'Conti', p: 2, t: '21:00' },
];
const geometry = [
  { id: 'Q10', r: 2, n: 4 },
  { id: 'Q2', r: 2, n: 4 },
  { id: 'S1', r: 0, n: 2 },
  { id: '?', r: -1, n: 4 },
];
const tables = geometry.map(() => ({}));
const sim = {
  open: OPEN,
  close: at(22),
  reset: 10,
  use: [[{ s: at(20), e: at(21), p: 4, k: 0 }], [], [{ s: at(21), e: at(22), p: 2, k: 2 }], []],
  out: [
    { s: at(20), e: at(21), w: 0, room: 2 },
    { lost: 'attesa oltre 20 min' },
    { s: at(21), e: at(22), w: 3, room: 0 },
  ],
  cov: minutes((t) => (t < at(21) ? 4 : t < at(22) ? 2 : 0)),
  waitL: minutes((t) => (t >= at(20, 30) && t < at(20, 50) ? 13 : 0)),
  occ: [minutes((t) => (t >= at(21) && t < at(22) ? 100 : 0)), minutes(() => 0), minutes((t) => (t < at(21) ? 50 : 0))],
};
const data = () => eveningData(sim, tables, geometry, res);

test('one row for each table of a room, by room and number', () => {
  assert.deepEqual(
    data().rows.map((r) => [r.id, r.index]),
    [
      ['S1', 2],
      ['Q2', 1],
      ['Q10', 0],
    ],
  );
  assert.deepEqual(data().rows[2].bars, [{ from: at(20), to: at(21), people: 4, name: 'Rossi' }]);
});

test('people by room through the evening', () => {
  const { series, from, to } = data();
  assert.deepEqual([from, to], [OPEN, at(22)]);
  assert.deepEqual(
    series.map((s) => s.room),
    [0, 1, 2],
  );
  assert.deepEqual(
    series.map((s) => [s.people[0], s.people[60], s.people[120]]),
    [
      [0, 2, 0],
      [0, 0, 0],
      [4, 0, 0],
    ],
  );
  assert.equal(series[0].people.length, length);
});

test('a moment tells who sits, what is being reset and what is free', () => {
  const d = data();
  const now = momentAt(d, at(20, 35));
  assert.deepEqual([now.seated, now.waiting], [4, 13]);
  assert.deepEqual(now.tables, [{ state: 'seated', people: 4, name: 'Rossi' }, ...Array(3).fill({ state: 'free' })]);
  assert.deepEqual(momentAt(d, at(21, 9)).tables[0], { state: 'reset' });
  assert.deepEqual(momentAt(d, at(21, 10)).tables[0], { state: 'free' });
  // Who has just left no longer counts.
  assert.equal(momentAt(d, at(21)).seated, 2);
});

test('the numbers of the evening', () => {
  const found = numbers(sim, res, 10);
  assert.deepEqual(
    found.map((n) => [n.label, n.value, n.note]),
    [
      ['Gruppi serviti', '2 su 3', undefined],
      ['Persone servite', '6', undefined],
      ['Gruppo perso', '13 persone', 'Ricci alle 20:30, attesa oltre 20 min'],
      ['Attesa media', '2 min', undefined],
      ['Picco', '4 persone', 'alle 20:00'],
      ['Persone per posto', '0,60', undefined],
    ],
  );
  assert.equal(found[2].problem, true);
});

test('the lost groups, when none or many', () => {
  const none = { ...sim, out: [sim.out[0], sim.out[2], sim.out[2]] };
  assert.deepEqual(numbers(none, res, 10)[2], { label: 'Gruppi persi', value: 'nessuno' });
  const two = { ...sim, out: [{ lost: "oltre l'ultimo ingresso" }, sim.out[1], sim.out[2]] };
  const lost = numbers(two, res, 10)[2];
  assert.equal(lost.label, 'Gruppi persi');
  assert.equal(lost.value, '17 persone');
  assert.equal(lost.note, "Rossi alle 20:00, oltre l'ultimo ingresso\nRicci alle 20:30, attesa oltre 20 min");
});

test('without seats or served people nothing is divided by zero', () => {
  const empty = { ...sim, out: [], cov: minutes(() => 0) };
  const found = numbers(empty, [], 0);
  assert.deepEqual(
    found.map((n) => n.value),
    ['0 su 0', '0', 'nessuno', '0 min', '0 persone', '-'],
  );
  assert.equal(found[4].note, undefined);
});

test('the table every 30 minutes', () => {
  const rows = halfHours(data());
  assert.deepEqual(
    rows.map((r) => r.time),
    ['20:00', '20:30', '21:00', '21:30', '22:00'],
  );
  assert.deepEqual(rows[1], { time: '20:30', rooms: ['0%', '0%', '50%'], seated: 4, waiting: 13 });
});

test('one person is said in the singular, and a group without a name is Senza nome', () => {
  const one = [{ id: 1, n: '  ', p: 1, t: '20:30' }];
  const sole = {
    ...sim,
    out: [{ lost: 'attesa oltre 20 min' }],
    use: [[{ s: at(20), e: at(21), p: 1, k: 0 }], [], [], []],
  };
  const found = numbers(sole, one, 10);
  assert.deepEqual([found[2].value, found[2].note], ['1 persona', 'Senza nome alle 20:30, attesa oltre 20 min']);
  assert.equal(numbers({ ...sim, out: [], cov: minutes(() => 1) }, [], 10)[4].value, '1 persona');
  assert.equal(eveningData(sole, tables, geometry, one).rows[2].bars[0].name, 'Senza nome');
});

test('more than three lost groups are counted, and only three are named', () => {
  const names = ['Uno', 'Due', 'Tre', 'Quattro', 'Cinque'];
  const many = names.map((n, i) => ({ id: i, n, p: i + 3, t: '20:30' }));
  const all = { ...sim, out: many.map(() => ({ lost: 'attesa oltre 20 min' })) };
  const line = (n) => `${n} alle 20:30, attesa oltre 20 min`;
  const found = numbers(all, many, 10)[2];
  assert.equal(found.value, '5\u00a0gruppi, 25\u00a0persone');
  assert.equal(found.note, [...names.slice(0, 3).map(line), 'e altri 2'].join('\n'));
  const four = numbers({ ...all, out: all.out.slice(0, 4) }, many.slice(0, 4), 10)[2];
  assert.equal(four.note.split('\n').at(-1), 'e un altro');
});

test('a free table of one module has its seats under its name, not while being reset', () => {
  const one = { id: 'R7', n: 4, m: [[0, 0]] };
  assert.deepEqual(momentText(one, { state: 'free' }), {
    id: 'R7',
    count: '4',
    group: '',
    part: '',
    locked: false,
    say: 'R7, 4 posti, libero',
  });
  assert.equal(momentText(one, { state: 'reset' }).count, '');
});

test('a group lost after midnight is named with its own time', () => {
  const late = [{ id: 1, n: 'Neri', p: 2, t: '01:30' }];
  const one = { ...sim, out: [{ lost: "oltre l'ultimo ingresso" }] };
  assert.equal(numbers(one, late, 10)[2].note, "Neri alle 01:30, oltre l'ultimo ingresso");
});
