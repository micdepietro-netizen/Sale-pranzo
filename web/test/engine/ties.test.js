// What a fixed table brings along: the other tables of its group, and those set
// up or taken apart with it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { solve } from '../../src/engine/plan.js';
import { checkEvening } from '../../src/evening/check.js';
import { seeded } from '../../src/reservations/generate.js';
import { DEFAULT_ZONES } from '../../src/state/defaults.js';
import { joinEvening, tightEvening } from '../evenings.js';
import { makeEnv, table } from '../helpers.js';

const SIM = { open: '19:30', reset: 20 };
const WORK = 600000;

function inputFor(reservations, { stock = null, zones = DEFAULT_ZONES, tables = [] } = {}) {
  return {
    reservations,
    tables,
    env: makeEnv({ zones }, reservations),
    sim: SIM,
    limits: { stock, maxMoves: 4 },
    work: WORK,
    seed: 1,
  };
}

const group = (id, p, t, fields) => ({ id, n: `G${id}`, t, d: 60, p, r: '', sh: 'A', ...fields });
const unnamed = (w) => w.replace(/^[SRQ]\d+: /, '').replace(/ (?:[SRQ]\d+|\?)$/, '');
const warnings = (tables, input) =>
  checkEvening(tables, input.reservations, input.env, SIM, input.limits).warnings.map(unnamed);

/** The plan of the input: nothing is wrong that the input does not have already. */
function replan(input) {
  const { best } = solve(input);
  const had = new Set(warnings(input.tables, input));
  assert.deepEqual(
    warnings(best.tables, input).filter((w) => !had.has(w)),
    [],
  );
  return best;
}

const at = (x, y, fields) => table({ x, y, ...fields });

test('the other tables of a group with a fixed one stay too, without becoming fixed', () => {
  const tables = [at(1600, 800, { k: 4, p: 1, lock: true }), at(1600, 1100, { k: 4, p: 1 })];
  const best = replan(inputFor([group(1, 20, '20:30', { tv: 2 })], { tables }));
  assert.deepEqual(best.tables, tables);
  assert.deepEqual([best.missing, best.people], [[], 20]);
});

// Two tables for 4, joined at 20:50 for a group of 6.
const JOINED = [
  at(150, 150, { p: 1, e: 1250 }),
  at(365, 150, { p: 2, e: 1250 }),
  at(150, 150, { k: 2, p: 3, s: 1250 }),
];
const AFTER = [group(1, 4, '19:30'), group(2, 4, '19:30'), group(3, 6, '21:00', { r: 'S' })];

for (const [name, chosen] of [
  ['the joined table', 2],
  ['one of the two tables joined later', 0],
]) {
  test(`fixing ${name} keeps those that slide with it`, () => {
    const tables = JOINED.map((t, i) => (i === chosen ? { ...t, lock: true } : t));
    const best = replan(inputFor(AFTER, { stock: 2, zones: [], tables }));
    assert.deepEqual(best.tables, tables);
    assert.deepEqual([best.missing, best.people], [[], 14]);
  });
}

test('a table set up at the same minute but more than 2 m away is not tied', () => {
  const tables = [at(150, 150, { p: 1, e: 1250, lock: true }), at(700, 150, { p: 2, e: 1250 })];
  const best = replan(inputFor(AFTER.slice(0, 2), { zones: [], tables }));
  assert.ok(!best.tables.some((t) => t.x === 700 && t.y === 150 && t.e === 1250));
});

test('a change of group on a table that stays ties nothing around it', () => {
  // The fixed table stands all evening: the one beside it, taken apart when its
  // group changes, has nothing to do with it.
  const tables = [
    at(150, 150, { p: 1, e: 1250, lock: true }),
    at(150, 150, { p: 2, s: 1250, lock: true }),
    at(300, 150, { p: 3, e: 1250 }),
  ];
  const reservations = [group(1, 4, '19:30'), group(2, 4, '21:00'), group(3, 4, '19:30', { r: 'Q' })];
  const best = replan(inputFor(reservations, { zones: [], tables }));
  assert.ok(!best.tables.some((t) => t.x === 300 && t.y === 150));
});

// Evenings that used to lose a table while it was needed once a part was fixed.
for (const [name, evening, seeds] of [
  ['join', joinEvening, [3, 7, 13]],
  ['tight', tightEvening, [7, 16]],
]) {
  test(`a plan made again after fixing a few records at random has no new warning (${name})`, () => {
    for (const seed of seeds) {
      const { reservations, stock } = evening(seed);
      const fields = { stock, zones: name === 'join' ? [] : DEFAULT_ZONES };
      const before = solve(inputFor(reservations, fields)).best;
      for (let draw = 0; draw < 3; draw++) {
        const rnd = seeded(seed * 31 + draw);
        const pool = before.tables.map((_, i) => i);
        const count = Math.min(pool.length, 1 + Math.floor(rnd() * 3));
        const chosen = Array.from({ length: count }, () => pool.splice(Math.floor(rnd() * pool.length), 1)[0]);
        const tables = before.tables.map((t, i) => (chosen.includes(i) ? { ...t, lock: true } : t));
        replan(inputFor(reservations, { ...fields, tables }));
      }
    }
  });
}
