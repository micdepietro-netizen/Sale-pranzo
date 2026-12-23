import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tableText } from '../../src/ui/plan/labels.js';

const res = [{ id: 1, n: 'Rossi', p: 10 }];
const resById = (id) => res.find((r) => r.id === id);
const text = (t, n, tables = [t]) => tableText(t, { id: 'Q2', n }, tables, resById);

test('a full table shows the people once', () => {
  assert.deepEqual(text({ p: 1 }, 10), { id: 'Q2', count: '10', group: 'Rossi', part: '', locked: false });
});

test('spare seats show people and seats', () => {
  res[0].p = 6;
  assert.equal(text({ p: 1 }, 8).count, '6/8');
  res[0].p = 10;
});

test('a table with no reservation shows its seats', () => {
  assert.deepEqual(text({ p: null }, 4), { id: 'Q2', count: '4 posti', group: '', part: '', locked: false });
  assert.equal(text({ p: 99 }, 4).group, '');
});

test('a group on two tables says which part this is', () => {
  const tables = [
    { p: 1, pp: 6 },
    { p: 1, pp: 4 },
  ];
  assert.deepEqual(
    tables.map((t) => [text(t, 6, tables).count, text(t, 6, tables).part]),
    [
      ['6', '1/2'],
      ['4/6', '2/2'],
    ],
  );
});

test('a divided group with no people per table shows the seats', () => {
  const tables = [{ p: 1 }, { p: 1 }];
  assert.equal(text(tables[0], 8, tables).count, '8 posti');
});

test('a fixed table is marked', () => {
  assert.equal(text({ p: 1, lock: true }, 10).locked, true);
});
