// When a table stands: one more reservation reads `s` and `e` as the search does.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitGroup } from '../../src/engine/insert.js';
import { solve } from '../../src/engine/plan.js';
import { table } from '../helpers.js';
import { inputFor, group, stocked, four, own, fit, ROSSI } from './insert.kit.js';

const fixed = (fields) => four({ lock: true, ...fields });

test('where one record of a table follows another the group changes and the table stands', () => {
  // G1 leaves it ready at 20:50; the group of 20:30 needs it across that minute.
  const tables = [fixed({ p: 1, e: 1290 }), four({ s: 1290 })];
  const reservations = [{ ...ROSSI, d: 60 }, group(2, 4, '21:00', { d: 60 })];
  const out = fit(tables, reservations[1], inputFor([reservations[0]], stocked(2)));
  assert.equal(own(out, 2).length, 1);
  const planned = solve(inputFor(reservations, { tables, ...stocked(2) })).best;
  assert.deepEqual(planned.missing, []);
});

test('a table taken away for a while is not set up again in between', () => {
  // G3 holds another table over part of its place from 20:50 to 23:20.
  const other = table({ x: 1680, y: 800, k: 2, h: [0, 0], p: 3, s: 1250, e: 1400, lock: true });
  const tables = [fixed({ p: 1, e: 1250 }), other, fixed({ s: 1400 })];
  const reservations = [{ ...ROSSI, d: 60 }, group(2, 4, '23:20', { d: 60 }), group(3, 4, '20:50', { d: 130 })];
  const planned = solve(inputFor(reservations, { tables, ...stocked(2) })).best;
  assert.deepEqual(planned.missing, []);
  const there = [reservations[0], reservations[2]];
  const out = fit(tables, reservations[1], inputFor(there, stocked(2)));
  assert.deepEqual(out, [tables[0], other, fixed({ s: 1480 }), four({ p: 2, s: 1400, e: 1480 })]);
});

test('the time of a table ends where it is taken away, whatever comes later', () => {
  // With a record that nobody holds, and with one of another group.
  for (const later of [fixed({ s: 1500 }), fixed({ p: 1, s: 1500 })]) {
    const reservations = later.p ? [group(1, 4, '01:00', { d: 60 })] : [];
    const out = fitGroup([fixed({ e: 1400 }), later], group(2, 4, '19:30', { d: 60 }), inputFor(reservations));
    assert.deepEqual(out.tables, [fixed({ e: 1170 }), later, four({ p: 2, s: 1170, e: 1400 })], `${later.p}`);
  }
});

test('a record of a group without a time holds its table only for its own s and e', () => {
  const tables = [fixed({ p: 9, e: 1250 }), fixed({ s: 1250 })];
  const reservations = [group(9, 4, '')];
  const two = group(2, 4, '21:00', { d: 60 });
  const planned = solve(inputFor([...reservations, two], { tables, ...stocked(2) })).best;
  assert.ok(planned.tables.some((t) => t.p === 2));
  const out = fitGroup(tables, two, inputFor(reservations, stocked(2)));
  assert.deepEqual(out.tables, [tables[0], fixed({ s: 1250, e: 1260 }), four({ p: 2, s: 1260 })]);
  // Before 20:50 it is held.
  assert.equal(fitGroup(tables, group(2, 4, '19:30', { d: 30 }), inputFor(reservations, stocked(2))).tables, null);
});

test('a stay of no minutes takes no table already there, its own or another', () => {
  const nobody = { ...ROSSI, p: 4, arr: 1170, left: 1170 };
  const input = { ...inputFor([nobody], stocked(4)), sim: { open: '19:30', reset: 0 } };
  for (const tables of [[four()], [four({ p: 1 })]]) {
    const out = fitGroup(tables, nobody, input);
    // What it gets is a table of its own, set up anew.
    assert.ok(out.tables && !out.tables.some((t) => t.p === 1 && t.x === 1600 && t.y === 800));
  }
});
