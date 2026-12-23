import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QUADRATA, RETTANGOLARE, ROOMS, SALETTA, roomAt, roomIndex } from '../../src/plan/rooms.js';

test('the three rooms have the measured sizes', () => {
  assert.deepEqual(
    ROOMS.map((r) => [r.k, r.name, r.w, r.h, r.mq]),
    [
      ['S', 'Saletta', 892, 440, '39,25'],
      ['R', 'Rettangolare', 1346, 565, '76,05'],
      ['Q', 'Quadrata', 886, 921, '81,60'],
    ],
  );
  assert.ok(Object.isFrozen(ROOMS[0]));
});

test('roomIndex by key', () => {
  assert.equal(roomIndex('S'), SALETTA);
  assert.equal(roomIndex('R'), RETTANGOLARE);
  assert.equal(roomIndex('Q'), QUADRATA);
  assert.equal(roomIndex(''), -1);
});

test('roomAt finds the room of a point; the opening counts as Rettangolare only when merged', () => {
  assert.equal(roomAt(100, 100, false), SALETTA);
  assert.equal(roomAt(1500, 700, false), QUADRATA);
  assert.equal(roomAt(1000, 100, false), RETTANGOLARE);
  assert.equal(roomAt(980, 200, false), -1);
  assert.equal(roomAt(980, 200, true), RETTANGOLARE);
  assert.equal(roomAt(980, 100, true), -1, 'wall beside the opening');
  assert.equal(roomAt(10, 10, true), -1);
});
