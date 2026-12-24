import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitGroup } from '../../src/engine/insert.js';
import { updateEvening } from '../../src/engine/keep.js';
import { solve } from '../../src/engine/plan.js';
import { table } from '../helpers.js';
import { group, inputFor, own, spot } from './insert.kit.js';

// Two couples leave, then their modules are joined for six at 21:00.
const reservations = [
  group(1, 2, '19:30', { d: 60 }),
  group(2, 2, '19:30', { d: 60 }),
  group(3, 6, '21:00', { d: 60 }),
];
const change = (fields) => [
  table({ x: 1600, y: 800, p: 1, e: 1250 }),
  table({ x: 1760, y: 800, p: 2, e: 1250 }),
  table({ x: 1600, y: 800, k: 2, p: 3, s: 1250, ...fields }),
];
const joined = (tables) => own(tables, 3).map((t) => [...spot(t), t.k, t.s, t.done]);
const last = (run) => {
  let step = run.next();
  while (!step.done) step = run.next();
  return step.value;
};

test('a move marked as done is set up already: kept in place before its minute, and still marked', () => {
  const tables = change({ done: true });
  const before = structuredClone(tables);
  const input = inputFor(reservations, { tables, now: 1240 });
  const kept = [[1600, 800, 2, 1250, true]];
  assert.deepEqual(joined(solve(input).best.tables), kept);
  assert.deepEqual(joined(last(updateEvening(input)).tables), kept);
  const out = fitGroup(tables, group(4, 2, '22:30'), input);
  assert.deepEqual(joined(out.tables), kept);
  assert.equal(out.tables.filter((t) => t.done).length, 1);
  assert.ok(out.tables.every((t) => !t.was && !t.lock));
  assert.deepEqual(tables, before);
});

test('a later group on a table set up earlier does not take the mark', () => {
  const tables = change({ done: true });
  const out = fitGroup(tables, group(4, 6, '22:30', { d: 60 }), inputFor(reservations, { tables, now: 1340 }));
  assert.equal(out.tables.filter((t) => t.done).length, 1);
  assert.ok(own(out.tables, 4).length && own(out.tables, 4).every((t) => !t.done));
});

test('a move past its minute and not marked changes nothing in the plan', () => {
  const input = (now) => inputFor(reservations, { tables: change(), now });
  const late = solve(input(1255)).best;
  assert.deepEqual(joined(late.tables), [[1600, 800, 2, 1250, undefined]]);
  assert.deepEqual(late.missing, []);
});
