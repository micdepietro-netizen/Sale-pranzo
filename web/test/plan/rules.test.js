import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ROOMS } from '../../src/plan/rooms.js';
import {
  accessWidth,
  fillOrder,
  mainAisle,
  roomGroup,
  roomGroups,
  seatGap,
  wallClearance,
} from '../../src/plan/rules.js';

const p = { seat: 45, side: 35, frow: 45, fside: 30, wallc: 30, main: 90, party: false };

test('normal service rules', () => {
  assert.equal(seatGap(p), 45);
  assert.equal(accessWidth(p), 35);
  assert.equal(wallClearance(p), 30);
  assert.equal(mainAisle(p), 90);
  assert.equal(accessWidth({ ...p, side: 0 }), 45, 'side falls back to seat');
  assert.equal(wallClearance({ ...p, wallc: undefined }), 0);
});

test('party rules', () => {
  const q = { ...p, party: true, frow: 50 };
  assert.equal(seatGap(q), 50);
  assert.equal(accessWidth(q), 30);
  assert.equal(mainAisle(q), 50);
  assert.equal(wallClearance(q), 30, 'space behind chairs stays the same at parties');
});

test('linked rooms count as one', () => {
  const g = (merge, doors) => [0, 1, 2].map((r) => roomGroup(r, { merge, doors }));
  assert.deepEqual(g(false, false), [0, 1, 2]);
  assert.deepEqual(g(true, false), [0, 0, 2]);
  assert.deepEqual(g(false, true), [0, 1, 1]);
  assert.deepEqual(g(true, true), [0, 0, 0]);
  assert.equal(roomGroup(-1, { merge: true, doors: true }), -1);
});

test('roomGroups keeps the order and groups linked rooms', () => {
  assert.deepEqual(roomGroups([2, 1, 0], { merge: false, doors: false }), [[2], [1], [0]]);
  assert.deepEqual(roomGroups([2, 1, 0], { merge: false, doors: true }), [[2, 1], [0]]);
  assert.deepEqual(roomGroups([2, 1, 0], { merge: true, doors: false }), [[2], [1, 0]]);
});

test('fillOrder maps keys to room indexes', () => {
  assert.deepEqual(fillOrder('QRS', ROOMS), [2, 1, 0]);
  assert.deepEqual(fillOrder('SRQ', ROOMS), [0, 1, 2]);
});
