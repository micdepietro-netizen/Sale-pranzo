import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze } from '../../src/checks/analyze.js';
import { fillRooms, prune } from '../../src/layout/fill.js';
import { seatsOf } from '../../src/tables/geom.js';
import { makeEnv, table } from '../helpers.js';

test('prune removes tables with warnings, last first', () => {
  const env = makeEnv();
  const ok = table({ x: 1800, y: 1000 });
  const over = [table({ x: 400, y: 300 }), table({ x: 440, y: 300 })];
  assert.deepEqual(prune([ok, ...over], env), [ok, over[0]]);
  assert.deepEqual(prune([ok], env), [ok]);
});

test('capacity fill: 41 single tables, 142 seats, all valid', async () => {
  const env = makeEnv({ zones: [[75, 75, 210, 440]] });
  let pauses = 0;
  const tables = await fillRooms(env, { pause: async () => pauses++ });
  const a = analyze(tables, env);
  assert.deepEqual(a.V.flat(), []);
  assert.ok(tables.every((t) => t.k === 1 && t.sh === 'I'));
  assert.equal(seatsOf(tables, env), 142);
  const perRoom = [0, 1, 2].map((r) => a.g.filter((g) => g.r === r));
  assert.deepEqual(
    perRoom.map((g) => [g.length, g.reduce((s, x) => s + x.n, 0)]),
    [
      [8, 25],
      [15, 54],
      [18, 63],
    ],
  );
  assert.equal(pauses, 6, 'one pause per room and variant');
});
