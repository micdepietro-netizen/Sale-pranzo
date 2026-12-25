import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { analyze } from '../../src/checks/analyze.js';
import { simulate, summary } from '../../src/sim/evening.js';
import { initialState } from '../../src/state/defaults.js';
import { makeEnv, table } from '../helpers.js';

const SIM = { open: '19:30', last: '22:30', close: '23:30', reset: 10, wait: 20, order: 'QRS' };
const res = (id, t, p, d, extra = {}) => ({ id, n: 'G' + id, t, p, d, r: '', ...extra });

function run(tables, reservations, sim = SIM) {
  const env = makeEnv({}, reservations);
  const a = analyze(tables, env, true);
  return { out: simulate(tables, a, reservations, sim), a };
}

// Two tables in Quadrata: a 4-seat and a 6-seat one.
const two = [table({ x: 1600, y: 800 }), table({ x: 1900, y: 800, k: 2 })];

test('a group sits at the smallest free table that fits', () => {
  const { out } = run(two, [res(1, '20:00', 4, 90)]);
  assert.deepEqual(out.out[0], { s: 1200, e: 1290, w: 0, table: 'Q1', room: 2 });
  assert.equal(out.open, 1170);
  assert.equal(out.cov[1200 - 1170], 4);
  assert.equal(out.occ[2][1200 - 1170], 50, 'one of two tables busy');
});

test('the next group waits for the table to be reset, or is lost after the maximum wait', () => {
  const r = [res(1, '20:00', 6, 60), res(2, '20:55', 6, 60), res(3, '20:55', 6, 60)];
  const { out } = run(two, r);
  assert.equal(out.out[0].table, 'Q2');
  assert.deepEqual(out.out[1], { s: 1270, e: 1330, w: 15, table: 'Q2', room: 2 }, 'free at 21:00 + 10 min reset');
  assert.deepEqual(out.out[2], { lost: 'attesa oltre 20 min' });
  assert.equal(out.waitL[1255 - 1170], 12);
});

test('arrivals after the last entry are lost; arrivals before opening wait for it', () => {
  const { out } = run(two, [res(1, '23:00', 2, 60), res(2, '18:00', 2, 60)]);
  assert.deepEqual(out.out[0], { lost: "oltre l'ultimo ingresso" });
  assert.equal(out.out[1].s, 1170);
});

test('a group with assigned tables uses them together', () => {
  const tables = [table({ x: 1600, y: 800, p: 1 }), table({ x: 1900, y: 800, k: 2, p: 1 })];
  const { out } = run(tables, [res(1, '20:00', 10, 90)]);
  assert.equal(out.out[0].table, 'Q1+Q2');
  assert.deepEqual(
    out.use.map((u) => u[0].p),
    [4, 6],
  );
});

test('a table reserved for a later group is not given away; a requested room is respected', () => {
  const tables = [table({ x: 1600, y: 800, p: 2 })];
  const r = [res(1, '20:00', 2, 30), res(2, '21:00', 2, 30)];
  const { out } = run(tables, r, { ...SIM, wait: 5 });
  assert.deepEqual(out.out[0], { lost: 'attesa oltre 5 min' });
  assert.equal(out.out[1].table, 'Q1');
  const roomOnly = run(two, [res(3, '20:00', 2, 30, { r: 'S' })], { ...SIM, wait: 0 });
  assert.deepEqual(roomOnly.out.out[0], { lost: 'attesa oltre 0 min' });
});

test('overlapping or outside tables are not used', () => {
  const tables = [table({ x: 10, y: 10 }), table({ x: 1600, y: 800 }), table({ x: 1640, y: 800 })];
  const { out } = run(tables, [res(1, '20:00', 2, 30)], { ...SIM, wait: 0 });
  assert.deepEqual(out.out[0], { lost: 'attesa oltre 0 min' });
  assert.deepEqual(out.nT, [0, 0, 0]);
});

test('closing after midnight and the timeline length', () => {
  const { out } = run(two, [res(1, '22:00', 4, 180)], { ...SIM, close: '00:30' });
  assert.equal(out.close, 1500, 'last group leaves at 01:00');
  assert.equal(out.cov.length, 1500 - 1170 + 1);
});

test('summary numbers', () => {
  const r = [res(1, '20:00', 6, 60), res(2, '20:55', 6, 60), res(3, '20:55', 6, 60)];
  const { out } = run(two, r);
  assert.deepEqual(summary(out, r, 10), {
    served: 2,
    lost: 1,
    peopleServed: 12,
    peopleLost: 6,
    avgWait: 7.5,
    peak: 6,
    peakAt: 1200,
    turnover: 1.2,
  });
  const empty = summary(run([], []).out, [], 0);
  assert.equal(empty.turnover, null);
  assert.equal(empty.avgWait, 0);
});

const LATE = { ...SIM, last: '01:00' };

test('a group after midnight comes at the end of the same evening', () => {
  const { out } = run(two, [res(1, '00:30', 4, 90)], LATE);
  assert.deepEqual(out.out[0], { s: 1470, e: 1560, w: 0, table: 'Q1', room: 2 });
  assert.equal(out.open, 1170);
});

test('a last entry after midnight keeps the groups of the evening', () => {
  const { out } = run(two, [res(1, '20:30', 4, 90)], { ...SIM, last: '00:30' });
  assert.equal(out.out[0].s, 1230);
  assert.equal(out.last, 1470);
});

test('after midnight, too, a group is lost past the last entry, however late', () => {
  const { out } = run(two, [res(1, '01:30', 2, 60), res(2, '05:59', 2, 60)], LATE);
  assert.deepEqual(out.out, [{ lost: "oltre l'ultimo ingresso" }, { lost: "oltre l'ultimo ingresso" }]);
});

test('from six in the morning a time is before the opening', () => {
  const { out } = run(two, [res(1, '06:00', 2, 60)], LATE);
  assert.equal(out.out[0].s, 1170);
});

test('with an opening before six, times are those of one day', () => {
  const night = { ...SIM, open: '00:30', last: '03:00', close: '04:00' };
  const { out } = run(two, [res(1, '00:10', 2, 30), res(2, '01:00', 2, 30), res(3, '23:00', 2, 30)], night);
  assert.equal(out.open, 30);
  assert.equal(out.out[0].s, 30);
  assert.equal(out.out[1].s, 60);
  assert.deepEqual(out.out[2], { lost: "oltre l'ultimo ingresso" });
});

test('the default evening is calculated as before midnight was told apart', () => {
  // Recorded from the app's first plan, before times after midnight changed.
  const recorded = JSON.parse(readFileSync(new URL('default-evening.json', import.meta.url), 'utf8'));
  const S = initialState();
  const env = { ...makeEnv(S.p, S.res), zones: S.zones };
  // Recorded with the 10 minutes between two groups of that time.
  const result = simulate(recorded.tables, analyze(recorded.tables, env, true), S.res, { ...S.sim, reset: 10 });
  assert.deepEqual(JSON.parse(JSON.stringify(result)), recorded.result);
});

test('a second group finds the normal seats at a table made tight for the first', () => {
  // Nine modules: 20 seats as made, 22 chosen for the first group.
  const tight = table({ x: 1540, y: 900, k: 9, manual: 1, sides: [11, 11, 0, 0], p: 1, of: 1 });
  const seated = (p) => run([tight], [res(1, '19:30', 22, 60), res(2, '21:30', p, 60)]).out.out;
  assert.equal(seated(22)[0].table, 'Q1');
  assert.equal(seated(22)[1].table, undefined);
  assert.equal(seated(20)[1].table, 'Q1');
});
