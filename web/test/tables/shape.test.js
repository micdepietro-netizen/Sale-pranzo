import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chairZones, heightOf, modulesOf, newTable, placeKey, rectOf, shape, widthOf } from '../../src/tables/shape.js';
import { table } from '../helpers.js';

const seats = (t, chair = 45) => chairZones(t, chair).length;

test('a single 80 × 80 table has four chairs, or two without heads', () => {
  assert.equal(seats(table({})), 4);
  assert.equal(seats(table({ h: [0, 0] })), 2);
  assert.equal(seats(table({ h: [1, 0] })), 3);
});

test('two tables side by side: 4 without heads, 6 with heads', () => {
  assert.equal(seats(table({ k: 2, h: [0, 0] })), 4);
  assert.equal(seats(table({ k: 2, h: [1, 1] })), 6);
});

test('three tables: 6 or 8 with heads', () => {
  assert.equal(seats(table({ k: 3, h: [0, 0] })), 6);
  assert.equal(seats(table({ k: 3, h: [1, 1] })), 8);
});

test('a row of 9 modules with heads seats 20 (party in Quadrata)', () => {
  assert.equal(seats(table({ k: 9, h: [1, 1] })), 20);
});

test('L shape: one chair at the inner corner, none inside if in=0', () => {
  const L = table({ sh: 'L', k: 4, a: 2, h: [0, 0] });
  const s = shape(L);
  assert.equal(s.n, 6);
  assert.deepEqual([s.w, s.h], [4, 3]);
  assert.equal(seats(L), 11);
  assert.equal(seats({ ...L, in: 0 }), 7, 'outer side and arm only');
  assert.equal(seats({ ...L, h: [1, 1] }), 13);
});

test('U shape (horseshoe)', () => {
  const U = table({ sh: 'U', k: 5, a: 2, h: [0, 0] });
  assert.equal(shape(U).n, 9);
  assert.deepEqual([shape(U).w, shape(U).h], [5, 3]);
  assert.equal(seats(U), 16, 'one chair at each inner corner');
  assert.equal(seats({ ...U, in: 0 }), 11);
  assert.equal(shape(table({ sh: 'U', k: 1, a: 1 })).k, 2, 'a U has at least 2 modules on the long side');
});

test('rotation swaps width and height; mirroring flips the L', () => {
  const t = table({ sh: 'L', k: 3, a: 1 });
  assert.deepEqual([widthOf(t), heightOf(t)], [240, 160]);
  const r = { ...t, rot: 1 };
  assert.deepEqual([widthOf(r), heightOf(r)], [160, 240]);
  assert.deepEqual(shape(t).c.at(-1), [2, 1]);
  assert.deepEqual(shape({ ...t, mir: 1 }).c.at(-1), [0, 1]);
});

test('a rotated single table keeps its heads on the short sides', () => {
  const zones = chairZones(table({ rot: 1, h: [1, 0] }), 45);
  assert.equal(zones.length, 3);
  assert.deepEqual(zones.map((z) => z[4]).sort(), [0, 1, 3]);
});

test('modules, rectangle and cache', () => {
  const t = table({ x: 100, y: 200, k: 2 });
  assert.deepEqual(modulesOf(t), [
    [100, 200, 80, 80],
    [180, 200, 80, 80],
  ]);
  assert.deepEqual(rectOf(t), [100, 200, 160, 80]);
  assert.equal(shape(t), shape({ ...t, x: 0 }), 'shapes are cached');
  assert.deepEqual(newTable(), table({}));
});

test('chair zones lie outside the table, chair deep', () => {
  const z = chairZones(table({ x: 100, y: 100 }), 45);
  assert.deepEqual(z, [
    [100, 55, 80, 45, 0],
    [180, 100, 45, 80, 1],
    [100, 180, 80, 45, 2],
    [55, 100, 45, 80, 3],
  ]);
});

test('no chair lies on a module or on another chair, however deep', () => {
  const overlap = ([ax, ay, aw, ah], [bx, by, bw, bh]) => ax < bx + bw && bx < ax + aw && ay < by + bh && by < ay + ah;
  for (const fields of [
    { sh: 'L', k: 2, a: 1 },
    { sh: 'U', k: 3, a: 3 },
    { sh: 'U', k: 4, a: 2, rot: 1 },
  ]) {
    for (const chair of [40, 45, 80, 100, 170]) {
      const t = table({ x: 400, y: 400, ...fields });
      const zones = chairZones(t, chair);
      for (const [i, z] of zones.entries()) {
        for (const other of [...modulesOf(t), ...zones.slice(i + 1)]) {
          assert.ok(!overlap(z, other), `${JSON.stringify(fields)} chair ${chair}`);
        }
      }
    }
  }
});

test('the key of a table says where it is and how it is made, not who sits at it or when', () => {
  const t = table({ x: 1600, y: 800, k: 2 });
  assert.equal(placeKey({ ...t, p: 3, s: 1200, e: 1300, lock: true }), placeKey(t));
  assert.equal(placeKey({ ...t, rot: undefined, mir: undefined }), placeKey(t));
  for (const fields of [{ x: 1605 }, { y: 805 }, { sh: 'L' }, { k: 3 }, { a: 1 }, { rot: 1 }, { mir: 1 }, { in: 0 }]) {
    assert.notEqual(placeKey({ ...t, ...fields }), placeKey(t), JSON.stringify(fields));
  }
  assert.notEqual(placeKey({ ...t, h: [1, 0] }), placeKey(t));
});
