import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitGroup } from '../../src/engine/insert.js';
import { planEvening, solve } from '../../src/engine/plan.js';
import { checkEvening } from '../../src/evening/check.js';
import { standsAt } from '../../src/evening/timeline.js';
import { modulesOf } from '../../src/tables/shape.js';
import { table } from '../helpers.js';
import { SIM, assertClean, group, inputFor, own } from './insert.kit.js';

const modules = (tables, at) => tables.filter((t) => standsAt(t, at)).reduce((n, t) => n + modulesOf(t).length, 0);
const at = (now) => ({ ...SIM, now });

// Two couples now at their tables, one booked for later, and a free table.
const evening = () => {
  const reservations = [
    group(1, 2, '19:30', { d: 60 }),
    group(2, 2, '20:00', { d: 120 }),
    group(3, 2, '21:30', { d: 60 }),
  ];
  const tables = [
    table({ x: 1600, y: 800, p: 1 }),
    table({ x: 1850, y: 800, p: 2 }),
    table({ x: 2100, y: 800, p: null }),
  ];
  return { reservations, tables };
};

test('from the opening on the tables are those in the room and groups at them stay', () => {
  const { reservations, tables } = evening();
  const input = inputFor(reservations, { tables, now: 1215 });
  const before = structuredClone(tables);
  const { best } = solve(input);
  assert.deepEqual(tables, before);
  assert.deepEqual(best.missing, []);
  for (const id of [1, 2]) {
    assert.deepEqual([own(best.tables, id)[0].x, own(best.tables, id)[0].y], [tables[id - 1].x, tables[id - 1].y]);
  }
  for (const minute of [1170, 1215, 1290, 1400]) assert.ok(modules(best.tables, minute) <= 3, `at ${minute}`);
  assert.deepEqual(checkEvening(best.tables, reservations, input.env, at(1215), input.limits).warnings, []);
  assert.deepEqual(solve(input).best, best);
});

test('a group gone is not planned and never missing', () => {
  const reservations = [group(1, 4, '19:30', { d: 60, left: 1200 }), group(2, 2, '21:00')];
  for (const now of [1150, 1215]) {
    const { best } = solve(inputFor(reservations, { now }));
    assert.ok(!best.missing.some((m) => m.id === 1), `at ${now}`);
    assert.equal(best.missing.length, now < 1170 ? 0 : 1);
  }
});

test('before the opening a group marked as arrived keeps its place and new tables still come in', () => {
  const reservations = [group(1, 2, '19:30', { arr: 1150 }), group(2, 2, '19:30')];
  const tables = [table({ x: 1600, y: 800, p: 1 })];
  const input = inputFor(reservations, { tables, now: 1160 });
  const plans = [...planEvening(input)].filter(Boolean);
  const { best } = solve(input);
  assert.ok(plans.every((plan) => plan.tables.every((t) => !t.lock && !t.lent)));
  assert.deepEqual([own(best.tables, 1)[0].x, own(best.tables, 1)[0].y], [1600, 800]);
  assert.ok(own(best.tables, 2).length);
  assertClean(best.tables, reservations, input);
});

test('during service fitGroup brings no table from storage and offers no past time', () => {
  const reservations = [group(1, 4, '19:30', { d: 120 })];
  const tables = [table({ x: 1600, y: 800, k: 2, h: [0, 0], p: 1 })];
  const asked = group(2, 4, '20:30');
  assert.ok(fitGroup(tables, asked, inputFor(reservations)).tables);
  const out = fitGroup(tables, asked, inputFor(reservations, { now: 1225 }));
  assert.equal(out.tables, null);
  assert.ok(
    out.times.every((t) => t >= '20:25'),
    String(out.times),
  );
});

test('a group at its table is never given another one', () => {
  const { reservations, tables } = evening();
  const out = fitGroup(tables, { ...reservations[0], p: 30 }, inputFor(reservations, { now: 1180 }));
  assert.deepEqual(out, { tables: null, times: [] });
});

test('tables join only from the present minute on', () => {
  const reservations = [group(1, 4, '19:30', { d: 60 }), group(2, 4, '19:30', { d: 60 })];
  const tables = [table({ x: 1600, y: 800, p: 1 }), table({ x: 1760, y: 800, p: 2 })];
  const out = fitGroup(tables, group(3, 6, '21:30'), inputFor(reservations, { tables, now: 1270 }));
  assert.ok(out.tables);
  const changes = out.tables.flatMap((t) => [t.s, t.e]).filter((m) => m !== undefined);
  assert.ok(changes.length && changes.every((m) => m >= 1270), String(changes));
});

test('a group whose table was still to be set up is seated again', () => {
  const reservations = [group(1, 4, '21:00')];
  // Its table was planned to appear later: during service that never happens.
  const tables = [table({ x: 1600, y: 800, p: null }), table({ x: 1900, y: 800, p: 1, s: 1250 })];
  const { best } = solve(inputFor(reservations, { tables, now: 1200 }));
  assert.deepEqual(best.missing, []);
});
