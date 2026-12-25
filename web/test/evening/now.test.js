import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkEvening } from '../../src/evening/check.js';
import { lateTables, opening, presence } from '../../src/evening/now.js';
import { interval } from '../../src/evening/timeline.js';
import { makeEnv, table } from '../helpers.js';

const SIM = { open: '19:30', reset: 20 };
const at = (now) => ({ ...SIM, now });
const group = (id, t, fields) => ({ id, n: `G${id}`, t, d: 60, p: 2, r: '', sh: 'A', ...fields });
const LIMITS = { stock: null, maxMoves: 4 };

test('a group marked as arrived holds its table past the estimate, until marked as gone', () => {
  const r = group(1, '19:30', { arr: 1170 });
  assert.equal(interval(r, at(1300)).to, 1300);
  assert.equal(interval(r, at(1180)).to, 1230);
  assert.equal(interval(r, SIM).to, 1230);
  assert.equal(interval({ ...r, left: 1240 }, at(1300)).ready, 1260);
});

test('who is at the table: the marks first, then the clock', () => {
  const r = group(1, '19:30');
  assert.equal(presence(r, SIM, 1169), 'due');
  assert.equal(presence(r, SIM, 1170), 'here');
  assert.equal(presence(r, SIM, 1230), 'gone');
  assert.equal(presence({ ...r, arr: 1170 }, SIM, 1300), 'here');
  assert.equal(presence({ ...r, left: 1200 }, SIM, 1201), 'gone');
  assert.equal(presence({ ...r, t: '' }, SIM, 1300), 'due');
  assert.equal(opening(SIM), 1170);
});

test('a group past its estimate makes the next one late: the check says it of the next', () => {
  const reservations = [group(1, '19:30', { arr: 1170 }), group(2, '21:00')];
  const tables = [table({ x: 1600, y: 800, p: 1, e: 1250 }), table({ x: 1600, y: 800, p: 2, s: 1250 })];
  const env = makeEnv({}, reservations);
  assert.deepEqual(lateTables(tables, reservations, env, at(1240)), []);
  assert.deepEqual(checkEvening(tables, reservations, env, at(1240), LIMITS).warnings, []);
  assert.deepEqual(lateTables(tables, reservations, env, at(1255)), [{ late: 1, next: 2, minutes: 15 }]);
  assert.deepEqual(checkEvening(tables, reservations, env, at(1255), LIMITS).warnings, [
    'G2: il suo tavolo non è pronto alle 21:00',
  ]);
  assert.deepEqual(lateTables(tables, reservations, env, SIM), []);
});

test('a group arrived late and then past its estimate: the next one is said once', () => {
  const reservations = [group(1, '19:30', { arr: 1185 }), group(2, '21:00')];
  const tables = [table({ x: 1600, y: 800, p: 1, e: 1260 }), table({ x: 1600, y: 800, p: 2, s: 1260 })];
  const env = makeEnv({}, reservations);
  for (const now of [1190, 1270]) {
    assert.deepEqual(checkEvening(tables, reservations, env, at(now), LIMITS).warnings, [
      'G2: il suo tavolo non è pronto alle 21:00',
    ]);
  }
});

test('past its estimate and still there: a next group arrived waits, one gone does not', () => {
  const tables = [
    table({ x: 1600, y: 800, p: 1, e: 1250 }),
    table({ x: 1600, y: 800, p: 2, s: 1250, e: 1340 }),
    table({ x: 1600, y: 800, p: 3, s: 1340 }),
  ];
  const said = (marks, now) => {
    const reservations = [group(1, '19:30', { arr: 1170 }), group(2, '21:00', marks), group(3, '22:30')];
    return checkEvening(tables, reservations, makeEnv({}, reservations), at(now), LIMITS).warnings;
  };
  assert.deepEqual(said({ arr: 1256 }, 1258), ['G2: il suo tavolo non è pronto alle 20:56']);
  assert.deepEqual(said({ left: 1200 }, 1255), []);
  // So late that the third one is at risk too.
  assert.deepEqual(said({ left: 1200 }, 1350), ['G3: il suo tavolo non è pronto alle 22:30']);
});

test('late with nobody waiting for the table says nothing', () => {
  const reservations = [group(1, '19:30', { arr: 1170 })];
  const env = makeEnv({}, reservations);
  const tables = [table({ x: 1600, y: 800, p: 1 })];
  assert.deepEqual(checkEvening(tables, reservations, env, at(1300), LIMITS).warnings, []);
});
