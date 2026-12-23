import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_WORK, planEvening, solve } from '../../src/engine/plan.js';
import { checkEvening } from '../../src/evening/check.js';
import { interval, moments } from '../../src/evening/timeline.js';
import { QUADRATA, SALETTA } from '../../src/plan/rooms.js';
import { DEFAULT_ZONES, SAMPLE_PARTIES } from '../../src/state/defaults.js';
import { geometry } from '../../src/tables/geom.js';
import { roomOfTable } from '../../src/tables/place.js';
import { modulesOf } from '../../src/tables/shape.js';
import { fullEvening, reuseEvening } from '../evenings.js';
import { makeEnv, table } from '../helpers.js';

const SIM = { open: '19:30', reset: 20 };
const LIMITS = { stock: null, maxMoves: 4 };
// Enough to show each rule; the full budget is for the evenings.
const WORK = 600000;

function inputFor(reservations, fields) {
  return {
    reservations,
    tables: [],
    env: makeEnv({ zones: DEFAULT_ZONES }, reservations),
    sim: SIM,
    limits: LIMITS,
    work: WORK,
    seed: 1,
    ...fields,
  };
}

const group = (id, p, fields) => ({ id, n: `G${id}`, t: '20:30', d: 120, p, r: '', sh: 'A', ...fields });

const check = (plan, input) => checkEvening(plan.tables, input.reservations, input.env, SIM, input.limits);

/** Every group of the plan has its seats, on tables of its own while it holds them. */
function assertSeats(plan, input) {
  const geom = geometry(plan.tables, input.env);
  const missing = new Set(plan.missing.map((m) => m.id));
  let people = 0;
  for (const r of input.reservations) {
    const own = plan.tables.flatMap((t, i) => (t.p === r.id ? [i] : []));
    if (missing.has(r.id)) {
      assert.deepEqual(own, [], r.n);
      continue;
    }
    const { from, ready } = interval(r, SIM);
    assert.ok(
      own.every((i) => (plan.tables[i].s ?? -Infinity) <= from && (plan.tables[i].e ?? Infinity) >= ready),
      r.n,
    );
    assert.ok(own.reduce((s, i) => s + geom[i].n, 0) >= r.p, r.n);
    people += r.p;
  }
  assert.equal(plan.people, people);
}

const people = (reservations) => reservations.reduce((s, r) => s + r.p, 0);

test('the measured evenings are reproduced', () => {
  const seen = [1, 3, 5].map((seed) => fullEvening(seed).reservations);
  assert.deepEqual(seen.map(people), [146, 147, 149]);
  assert.deepEqual(
    seen.map((r) => r.length),
    [31, 30, 29],
  );
});

test('a full evening is planned with few people left out and no warnings', () => {
  const input = inputFor(fullEvening(1).reservations, { work: DEFAULT_WORK });
  const { first, best } = solve(input);
  const left = best.missing.reduce((s, m) => s + input.reservations.find((r) => r.id === m.id).p, 0);
  assert.ok(left <= 6, `${left} people left out`);
  assert.deepEqual(check(first, input).warnings, []);
  assert.deepEqual(check(best, input).warnings, []);
  assert.deepEqual(best.moves, []);
  assertSeats(best, input);
  assert.ok(best.people >= first.people);
  assert.ok(best.work <= input.work + 50000, `work ${best.work}`);
});

for (const seed of [1, 2]) {
  test(`everyone has a table when each one is used twice (${seed})`, () => {
    const input = inputFor(reuseEvening(seed).reservations, { work: DEFAULT_WORK });
    const { best } = solve(input);
    assert.deepEqual(best.missing, []);
    assert.deepEqual(check(best, input).warnings, []);
    assertSeats(best, input);
    assert.ok(best.work < input.work, 'stops as soon as everyone is seated');
  });
}

test('the same input gives the same plan, however slow the device', (t) => {
  const input = inputFor(fullEvening(3).reservations);
  const before = solve(input);
  let clock = 0;
  t.mock.method(performance, 'now', () => (clock += 5));
  t.mock.method(Date, 'now', () => (clock += 5));
  assert.deepEqual(solve(input), before);
});

test('every plan yielded is valid and better, with pauses between them', () => {
  const input = inputFor(fullEvening(5).reservations, { work: DEFAULT_WORK });
  let pauses = 0;
  const plans = [];
  for (const plan of planEvening(input)) {
    if (!plan) pauses++;
    else plans.push(plan);
  }
  assert.ok(pauses > 10, `${pauses} pauses`);
  assert.ok(plans.length > 1);
  plans.forEach((plan, i) => {
    assert.deepEqual(check(plan, input).warnings, []);
    assertSeats(plan, input);
    if (i) assert.ok(plan.people >= plans[i - 1].people);
  });
});

test('a reservation without a time or people is left out with the reason', () => {
  const input = inputFor([group(1, 4), group(2, 4, { t: '' }), group(3, 0), group(4, 6)]);
  const { best } = solve(input);
  assert.deepEqual(best.missing, [
    { id: 2, why: 'time' },
    { id: 3, why: 'people' },
  ]);
  assertSeats(best, input);
  assert.equal(best.people, 10);
  // Done at once: the two full checks are nearly all the work.
  assert.ok(best.work >= 40000 && best.work < 60000, `work ${best.work}`);
});

test('nothing to plan gives an empty plan', () => {
  const { first, best } = solve(inputFor([]));
  assert.deepEqual([first.tables, best.tables, best.missing, best.people], [[], [], [], 0]);
});

test('a group larger than every room finds no room', () => {
  const input = inputFor([group(1, 400), group(2, 4)]);
  const { best } = solve(input);
  assert.deepEqual(best.missing, [{ id: 1, why: 'room' }]);
  assert.equal(best.people, 4);
});

test('a group too large for one table is divided, and every group gets the room it asks for', () => {
  const input = inputFor([group(1, 40, { r: 'Q' }), group(2, 4, { r: 'S' })]);
  const { best } = solve(input);
  assert.deepEqual(best.missing, []);
  assert.ok(best.tables.filter((t) => t.p === 1).length > 1);
  for (const t of best.tables) assert.equal(roomOfTable(t, false), t.p === 1 ? QUADRATA : SALETTA);
  assert.deepEqual(check(best, input).warnings, []);
  assertSeats(best, input);
});

test('a requested room is never exchanged for another', () => {
  const input = inputFor([group(1, 60, { r: 'S' }), group(2, 4)]);
  const { best } = solve(input);
  assert.deepEqual(best.missing, [{ id: 1, why: 'room' }]);
});

test('a table that fits but cannot be reached is taken out again', () => {
  // A passage this wide cannot be kept to every position the search finds.
  const input = inputFor(
    SAMPLE_PARTIES.map((p, i) => group(i + 1, p)),
    { env: makeEnv({ zones: DEFAULT_ZONES, side: 60 }), work: 300000 },
  );
  const { best } = solve(input);
  assert.deepEqual(check(best, input).warnings, []);
  assert.ok(best.people > 40, `${best.people} people`);
});

test('no more modules stand than the restaurant owns', () => {
  const input = inputFor(
    SAMPLE_PARTIES.map((p, i) => group(i + 1, p)),
    { limits: { stock: 5, maxMoves: 4 }, work: 200000 },
  );
  const { best } = solve(input);
  for (const { idx } of moments(best.tables)) {
    assert.ok(idx.reduce((n, i) => n + modulesOf(best.tables[i]).length, 0) <= 5);
  }
  assert.ok(best.tables.length > 0);
  assert.ok(best.missing.every((m) => m.why === 'room'));
  assertSeats(best, input);
});

test('fixed tables stay where they are and keep their groups, even too close to each other', () => {
  const fixed = [table({ x: 1600, y: 800, p: 1, lock: true }), table({ x: 1700, y: 800, p: null, lock: true })];
  const copy = structuredClone(fixed);
  const input = inputFor([group(1, 4), group(2, 4), group(3, 8)], {
    tables: [...fixed, table({ x: 2000, y: 1200, p: 2 })],
  });
  const { best } = solve(input);
  assert.deepEqual(best.tables.slice(0, 2), copy);
  assert.deepEqual(best.missing, []);
  assert.equal(best.people, 16);
  assert.ok(best.tables.slice(2).every((t) => t.p === 2 || t.p === 3));
  const out = check(best, input);
  assert.ok(out.warnings.length > 0);
  assert.ok(out.byTable.slice(2).every((texts) => !texts.length));
});

test('a fixed table is not offered to a later group', () => {
  const input = inputFor([group(1, 4, { t: '19:30', d: 60 }), group(2, 4, { t: '22:00', d: 60 })], {
    tables: [table({ x: 1600, y: 800, p: 1, lock: true })],
  });
  const { best } = solve(input);
  assert.equal(best.tables.length, 2);
  assert.notDeepEqual([best.tables[1].x, best.tables[1].y], [1600, 800]);
});

test('a search with nothing that can be placed, or no work to do it, still ends with a plan', () => {
  const none = inputFor([group(1, 4)], { limits: { stock: 0, maxMoves: 4 } });
  const idle = inputFor([group(1, 4)], { work: 0 });
  for (const input of [none, idle]) {
    const { first, best } = solve(input);
    assert.deepEqual([first.tables, best.tables, best.missing], [[], [], [{ id: 1, why: 'room' }]]);
  }
});
