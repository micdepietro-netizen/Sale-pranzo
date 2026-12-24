// The records that are one table standing in one place.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { standOf } from '../../src/evening/stand.js';

const table = (more) => ({ x: 1600, y: 800, sh: 'I', k: 2, a: 0, rot: 0, mir: 0, h: [1, 1], in: 1, ...more });

test('a table used by several groups is every record on its modules', () => {
  const tables = [table({ e: 1200 }), table({ s: 1200, e: 1300 }), table({ s: 1400 }), table({ x: 1900 })];
  assert.deepEqual(standOf(tables, tables[1]), tables.slice(0, 3));
  assert.deepEqual(standOf(tables, tables[3]), [tables[3]]);
});

test('turned end for end it is the same place', () => {
  const tables = [table({ e: 1200 }), table({ s: 1200, rot: 2 })];
  assert.deepEqual(standOf(tables, tables[0]), tables);
});

test('a table that was carried away in between is another stand', () => {
  // The two modules serve elsewhere between 20:00 and 21:40, then come back.
  const tables = [table({ e: 1200 }), table({ x: 1640, s: 1200, e: 1300 }), table({ s: 1300 })];
  assert.deepEqual(standOf(tables, tables[0]), [tables[0]]);
  assert.deepEqual(standOf(tables, tables[2]), [tables[2]]);
});

test('two tables that stand together are two, also on the same modules', () => {
  // No times at all: two tables put one on the other.
  const plain = [table(), table()];
  assert.deepEqual(standOf(plain, plain[1]), [plain[1]]);
  const timed = [table({ e: 1200 }), table({ e: 1200 }), table({ s: 1200 })];
  assert.deepEqual(standOf(timed, timed[1]), [timed[1], timed[2]]);
});
