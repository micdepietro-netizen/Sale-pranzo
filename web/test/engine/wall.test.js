import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitGroup } from '../../src/engine/insert.js';
import { solve } from '../../src/engine/plan.js';
import { ROOMS } from '../../src/plan/rooms.js';
import { chairZones } from '../../src/tables/shape.js';
import { makeEnv, table } from '../helpers.js';
import { assertClean, group, inputFor, seatsOfGroup } from './insert.kit.js';

// Everything is kept free but a band under the top wall of the Quadrata, too low
// for a table with chairs on both sides.
const narrow = (reservations) =>
  makeEnv(
    { zones: ROOMS.map((R, i) => (i === 2 ? [R.x, R.y + 160, R.w, R.h - 160] : [R.x, R.y, R.w, R.h])) },
    reservations,
  );
const asked = group(1, 4, '20:30');
const inputs = (fields) => inputFor([asked], { env: narrow([asked]), ...fields });

test('when nothing else has a place a table goes against the wall, and the answer says so', () => {
  const input = inputs();
  const out = fitGroup([], asked, input);
  assert.equal(out.wall, true);
  assert.deepEqual(out.times, []);
  assert.ok(seatsOfGroup(out.tables, 1, input.env) >= 4);
  assert.ok(seatsOfGroup(out.tables, 1, input.env) < chairZones(out.tables[0], input.env.p.chair).length);
  assertClean(out.tables, [asked], input);
});

test('a plan seats the group it would leave out against the wall, and names it', () => {
  const input = inputs({ work: 0 });
  const { best } = solve(input);
  assert.deepEqual([best.wall, best.missing, best.people], [[1], [], 4]);
  assertClean(best.tables, [asked], input);
});

test('during service one table comes from storage for the wall, never beyond the stock', () => {
  const there = group(2, 4, '20:00');
  const tables = [table({ x: 1600, y: 800, p: 2 })];
  const input = inputFor([there], { env: narrow([asked, there]), tables, now: 1200 });
  const out = fitGroup(tables, asked, input);
  assert.deepEqual([out.wall, out.tables.length], [true, 2]);
  assert.equal(fitGroup(tables, asked, { ...input, limits: { stock: 1, maxMoves: 4 } }).tables, null);
  assert.equal(fitGroup([], asked, inputs({ limits: { stock: 0, maxMoves: 4 } })).tables, null);
});
