import assert from 'node:assert/strict';
import { test } from 'node:test';
import { N, prefix } from '../../src/core/grid.js';
import { findPosition, flushStrip } from '../../src/layout/findpos.js';
import { makeEnv, table } from '../helpers.js';

const env = makeEnv();
const blocked = (r) => prefix(env.floor.notRoom[r]);

test('first position from the top left, respecting the space behind chairs', () => {
  const [t, fp, bb] = findPosition(table({}), 0, env, { blocked: blocked(0), placed: [] });
  assert.deepEqual([t.x, t.y], [150, 150], '45 cm chair + 30 cm behind it from the walls');
  assert.equal(fp.length, 5);
  assert.deepEqual(bb, [105, 105, 170, 170]);
});

test('scan orders: from the right, from the bottom, by columns', () => {
  const at = (order) => {
    const [t] = findPosition(table({}), 0, env, { blocked: blocked(0), placed: [], order });
    return [t.x, t.y];
  };
  assert.deepEqual(at(1), [810, 150]);
  assert.deepEqual(at(2), [150, 360]);
  assert.deepEqual(at(3), [810, 360]);
  assert.deepEqual(at(4), [150, 150]);
});

test('keeps the gap from tables already placed', () => {
  const first = findPosition(table({}), 0, env, { blocked: blocked(0), placed: [] });
  const second = findPosition(table({}), 0, env, { blocked: blocked(0), placed: [[first[1], first[2]]] });
  assert.equal(second[0].x - (first[2][0] + first[2][2]), 45 + 45, 'its own chair plus 45 cm');
});

test('rows: only the given y values', () => {
  const [t] = findPosition(table({ k: 2 }), 0, env, { blocked: blocked(0), placed: [], rows: [300, 9999] });
  assert.equal(t.y, 300);
  assert.equal(findPosition(table({ k: 2 }), 0, env, { blocked: blocked(0), placed: [], rows: [9999] }), null);
});

test('wallOk: a table may lose chairs only when flush with the wall, keeping at least two', () => {
  const [t] = findPosition(table({}), 0, env, { blocked: blocked(0), placed: [], wallOk: true });
  assert.deepEqual([t.x, t.y], [75, 75], 'corner table with two chairs');
});

test('accept and occupied can veto positions', () => {
  const never = findPosition(table({}), 0, env, { blocked: blocked(0), placed: [], accept: () => false });
  assert.equal(never, null);
  const all = new Uint8Array(N).fill(1);
  assert.equal(findPosition(table({}), 0, env, { blocked: blocked(0), placed: [], occupied: prefix(all) }), null);
});

test('flushStrip is the 5 cm strip beyond the table edge on the chair side', () => {
  const t = table({ x: 100, y: 100 });
  assert.deepEqual(flushStrip(t, [100, 55, 80, 45, 0]), [100, 95, 80, 5]);
  assert.deepEqual(flushStrip(t, [180, 100, 45, 80, 1]), [180, 100, 5, 80]);
  assert.deepEqual(flushStrip(t, [100, 180, 80, 45, 2]), [100, 180, 80, 5]);
  assert.deepEqual(flushStrip(t, [55, 100, 45, 80, 3]), [95, 100, 5, 80]);
});
