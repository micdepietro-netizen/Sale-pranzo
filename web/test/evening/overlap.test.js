// Two tables one on the other, by mistake: each still says its own group.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { seatedByRoom, tableStates } from '../../src/evening/states.js';
import { buildFloor } from '../../src/plan/floor.js';
import { initialState } from '../../src/state/defaults.js';

const table = (more) => ({ x: 1600, y: 800, sh: 'I', k: 2, a: 0, rot: 0, mir: 0, h: [1, 1], in: 1, ...more });
const { p, sim } = initialState();
const env = { p, floor: buildFloor(p), zones: [], resById: () => undefined };

test('overlapping tables of the same minute show their own groups', () => {
  const tables = [table({ p: 1 }), table({ x: 1680, p: 2 })];
  const res = [
    { id: 1, n: 'Riva', t: '20:00', d: 120, p: 4 },
    { id: 2, n: 'Ferri', t: '20:00', d: 120, p: 4 },
  ];
  const at = { at: 1230, now: null };
  assert.deepEqual(
    tableStates(tables, res, env, sim, at).map((s) => s.who?.name),
    ['Riva', 'Ferri'],
  );
  assert.equal(
    seatedByRoom(tables, res, env, sim, at).reduce((sum, r) => sum + r.seated, 0),
    8,
  );
});
