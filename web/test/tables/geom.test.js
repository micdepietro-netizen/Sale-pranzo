import assert from 'node:assert/strict';
import { test } from 'node:test';
import { footprintGap, geometry, seatsOf, tooCloseToWall } from '../../src/tables/geom.js';
import { roomOfTable } from '../../src/tables/place.js';
import { makeEnv, table } from '../helpers.js';

const env = makeEnv();

test('tables are named by room, top to bottom, left to right', () => {
  const ts = [
    table({ x: 1600, y: 900 }),
    table({ x: 1200, y: 300 }),
    table({ x: 1600, y: 750 }),
    table({ x: 400, y: 300 }),
  ];
  assert.deepEqual(
    geometry(ts, env).map((g) => g.id),
    ['Q2', 'R1', 'Q1', 'S1'],
  );
  assert.equal(geometry([table({ x: 0, y: 0 })], env)[0].id, '?');
});

test('chairs against a wall or another table are dropped', () => {
  const [wall] = geometry([table({ x: 75, y: 300 })], env);
  assert.equal(wall.plan, 4);
  assert.equal(wall.n, 3, 'left chair would be inside the wall');
  const pair = geometry([table({ x: 400, y: 300 }), table({ x: 480, y: 300 })], env);
  assert.deepEqual(
    pair.map((g) => g.n),
    [3, 3],
  );
  assert.equal(pair[0].grp, pair[1].grp, 'touching tables form one group');
});

test('seatsOf sums the seats', () => {
  assert.equal(seatsOf([table({ x: 400, y: 300 }), table({ x: 600, y: 300, k: 3 })], env), 12);
  assert.equal(seatsOf([table({ x: 700, y: 300, k: 3 })], env), 7, 'head chair would be in the wall');
});

test('footprintGap: shortest distance, shortcut when far', () => {
  const a = [[0, 0, 10, 10]];
  const b = [[30, 0, 10, 10]];
  assert.equal(footprintGap(a, b, a[0], b[0], 45), 20);
  assert.equal(footprintGap(a, b, a[0], b[0], 10), 20, 'far apart: answered from the outer rectangles');
  assert.equal(footprintGap(a, b, null, null, 45), 20);
});

test('tooCloseToWall: needs the clearance behind the chair, except along the pillars', () => {
  const chair = (x, y, side) => [x, y, 80, 45, side];
  assert.equal(tooCloseToWall(chair(400, 80, 0), 0, 30, env.floor), true);
  assert.equal(tooCloseToWall(chair(400, 200, 0), 0, 30, env.floor), false);
  assert.equal(tooCloseToWall(chair(400, 80, 0), 0, 0, env.floor), false, 'no rule');
  assert.equal(
    tooCloseToWall(chair(1600, 590, 2), 1, 30, env.floor),
    false,
    'against the pillars nobody passes anyway',
  );
});

test('roomOfTable uses the centre', () => {
  assert.equal(roomOfTable(table({ x: 940, y: 250 }), false), -1);
  assert.equal(roomOfTable(table({ x: 940, y: 250 }), true), 1);
});
