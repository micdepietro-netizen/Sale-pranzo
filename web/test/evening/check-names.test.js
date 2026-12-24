// The checks of the evening with the names of its tables, a layout at a time.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildFloor } from '../../src/plan/floor.js';
import { checkEvening, layoutsAhead } from '../../src/evening/check.js';
import { initialState } from '../../src/state/defaults.js';

const table = (more) => ({ x: 1600, y: 800, sh: 'I', k: 2, a: 0, rot: 0, mir: 0, h: [1, 1], in: 1, ...more });
const { p } = initialState();
const env = { p, floor: buildFloor(p), zones: [], resById: () => undefined };
const sim = { open: '19:30', reset: 20 };
const limits = { stock: null, maxMoves: null };

// Two tables too close from 20:00 on.
const tables = [table({ e: 1200 }), table({ s: 1200 }), table({ x: 1770, s: 1200 })];

test('a problem names the tables as the evening does', () => {
  const names = ['Q1', 'Q1', 'Q9'];
  const { warnings, byTable } = checkEvening(tables, [], env, sim, limits, new Map(), { names });
  assert.ok(
    warnings.some((w) => w.startsWith('Q9: ') && w.endsWith('verso Q1')),
    warnings.join('\n'),
  );
  assert.ok(
    byTable[1].some((w) => w.endsWith('verso Q9')),
    byTable[1].join('\n'),
  );
});

test('the layouts can be analysed one at a time beforehand', () => {
  const layouts = new Map();
  let steps = 0;
  const ahead = layoutsAhead(tables, env, layouts);
  while (!ahead.next().done) steps++;
  assert.equal(steps, 2);
  assert.equal(layouts.size, 2);
  const ready = checkEvening(tables, [], env, sim, limits, layouts);
  assert.deepEqual(ready, checkEvening(tables, [], env, sim, limits));
  assert.equal(layouts.size, 2);
});
