import assert from 'node:assert/strict';
import { test } from 'node:test';
import { solve } from '../../src/engine/plan.js';
import { STARTS_WORK } from '../../src/engine/starts.js';
import { checkEvening } from '../../src/evening/check.js';
import { seeded } from '../../src/reservations/generate.js';
import { makeEnv } from '../helpers.js';
import { CLOSE, EIGHTEEN, TWENTY, WIDE, bookings } from './starts.kit.js';

const SIM = { open: '19:30', reset: 20 };
const LIMITS = { stock: 81, maxMoves: 4 };
function inputOf(reservations, settings, fields) {
  return {
    reservations,
    tables: [],
    env: makeEnv({ zones: [[75, 75, 210, 440]], ...settings }, reservations),
    sim: SIM,
    limits: LIMITS,
    seed: 1,
    ...fields,
  };
}

const seated = (tables) => new Set(tables.map((t) => t.p).filter((p) => p != null)).size;
const warnings = (tables, input) => checkEvening(tables, input.reservations, input.env, SIM, LIMITS).warnings;

test('when a group is left out the search tries other starts and seats everyone', () => {
  for (const [rows, free, settings] of [
    [EIGHTEEN, true, WIDE],
    [TWENTY, false, WIDE],
  ]) {
    const input = inputOf(bookings(rows, free), settings);
    const alone = solve({ ...input, starts: false }).best;
    assert.equal(alone.missing.length, 1);
    const { first, best } = solve(input);
    assert.deepEqual(best.missing, []);
    assert.equal(seated(best.tables), rows.length);
    assert.deepEqual(warnings(best.tables, input), []);
    assert.ok(first.missing.length > 0);
    assert.ok(best.work <= alone.work + STARTS_WORK);
    assert.deepEqual(solve(input).best, best);
  }
});

test('when everyone fits the other starts change nothing', () => {
  const input = inputOf(bookings(TWENTY, false), CLOSE);
  const { best } = solve(input);
  assert.deepEqual(best.missing, []);
  assert.deepEqual(best, solve({ ...input, starts: false }).best);
});

/** One sitting with about as many people as the rooms hold, some wishing a room or heads. */
function crowded(seed) {
  const rnd = seeded(seed * 31337 + 7);
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const target = 140 + Math.floor(rnd() * 30);
  const reservations = [];
  for (let sum = 0; sum < target;) {
    const id = reservations.length + 1;
    const p = pick([2, 4, 4, 4, 5, 6, 6, 6, 7, 8, 9, 9, 10, 12, 20]);
    const t = pick(['19:30', '20:00', '20:30', '20:30', '20:30', '20:45', '21:00']);
    const r = rnd() < 0.5 ? pick(['Q', 'R', 'S']) : '';
    const sh = rnd() < 0.8 ? 'I' : 'A';
    const cap = rnd() < 0.55 ? 'si' : rnd() < 0.4 ? 'no' : '';
    reservations.push({ id, n: `G${id}`, p, t, d: 120, r, sh, cap });
    sum += p;
  }
  return reservations;
}

test('the wall never leaves the plan of other starts behind the one of the search alone', () => {
  // Here another start seats more than the search, and the wall then adds less to it.
  const input = inputOf(crowded(13), { doors: true, merge: false, rows: true });
  assert.ok(solve(input).best.people >= solve({ ...input, starts: false }).best.people);
});
