import assert from 'node:assert/strict';
import { test } from 'node:test';
import { W, cells } from '../../src/core/grid.js';
import { buildFloor, zoneMask } from '../../src/plan/floor.js';
import { RQ_DOORS } from '../../src/plan/rooms.js';

const at = (x, y) => Math.round(y / 5) * W + Math.round(x / 5);

test('room cells are free and belong to their room', () => {
  const f = buildFloor({ doors: false, merge: false });
  assert.equal(f.free[at(500, 300)], 1);
  assert.equal(f.room[at(500, 300)], 0);
  assert.equal(f.room[at(1800, 1000)], 2);
  assert.equal(f.free[at(30, 30)], 0, 'outside the building');
});

test('pillars and closed doors are blocked; open doors are free', () => {
  const closed = buildFloor({ doors: false, merge: false });
  const open = buildFloor({ doors: true, merge: false });
  const door = at(RQ_DOORS[0][0] + 100, RQ_DOORS[0][1] + 12);
  assert.equal(closed.free[door], 0);
  assert.equal(open.free[door], 1);
  assert.equal(closed.free[at(1470, 650)], 0, 'corner pillar of Quadrata');
});

test('entrance seeds and the opening', () => {
  const f = buildFloor({ doors: false, merge: false });
  assert.equal(f.seeds.length, 2);
  assert.ok(f.seeds.every((s) => s.length > 0 && s.every((c) => f.free[c])));
  assert.equal(f.free[at(980, 200)], 1, 'opening between Saletta and Rettangolare');
});

test('merged rooms share the "inside" mask', () => {
  const sep = buildFloor({ doors: false, merge: false });
  const merged = buildFloor({ doors: false, merge: true });
  const inSaletta = at(500, 300);
  assert.equal(sep.notRoom[1][inSaletta], 1);
  assert.equal(merged.notRoom[1][inSaletta], 0);
  assert.equal(merged.notRoom[0][at(980, 200)], 0, 'opening is inside when merged');
  assert.equal(merged.notRoom[2][inSaletta], 1);
});

test('zoneMask marks the zones', () => {
  const m = zoneMask([[75, 75, 210, 440]]);
  let n = 0;
  cells([75, 75, 210, 440], (c) => (n += m[c]));
  assert.equal(n, 42 * 88);
  assert.equal(
    zoneMask(undefined).reduce((a, b) => a + b, 0),
    0,
  );
});
