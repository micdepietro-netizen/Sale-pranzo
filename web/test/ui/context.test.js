// What an arrangement said of the groups stays only as long as it is true.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initialState } from '../../src/state/defaults.js';
import { ctx, forgetArrangement, rebuildFloor, refresh } from '../../src/ui/context.js';

const res = [
  { id: 1, n: 'Rossi', t: '20:30', p: 4, d: 120, r: '', sh: 'A' },
  { id: 2, n: 'Verdi', t: '20:30', p: 4, d: 120, r: '', sh: 'A' },
];
const table = (p) => ({ x: 1600, y: 800, sh: 'I', k: 2, a: 0, rot: 0, mir: 0, h: [1, 1], in: 1, p });

test('a group without room is one only while it exists and has no table', () => {
  ctx.S = { ...initialState(), tables: [], res: [...res] };
  rebuildFloor();
  ctx.unplaced = [1, 2, 3];
  refresh();
  assert.deepEqual(ctx.unplaced, [1, 2]);
  ctx.S.tables.push(table(1));
  refresh(true);
  assert.deepEqual(ctx.unplaced, [2]);
  ctx.S.res = [res[0]];
  refresh();
  assert.deepEqual(ctx.unplaced, []);
});

test('another list or evening forgets the arrangement', () => {
  Object.assign(ctx, { unplaced: [2], autoSplit: [[1, 2]] });
  forgetArrangement();
  assert.deepEqual([ctx.unplaced, ctx.autoSplit], [[], []]);
});
