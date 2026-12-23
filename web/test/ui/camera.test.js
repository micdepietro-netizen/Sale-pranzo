import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pan, reveal, roomCamera, zoomAt } from '../../src/ui/plan/camera.js';

const PHONE = { w: 412, h: 892, top: 174, right: 0, bottom: 152, left: 0 };

test('on a phone Quadrata fills the height between the bars', () => {
  const c = roomCamera(2, PHONE);
  assert.ok(Math.abs(c.k - 558 / 1536) < 0.001);
  assert.ok((50 - c.y) * c.k >= 174 && (1586 - c.y) * c.k <= 740); // outer walls clear of the bars
  assert.ok((2368 - c.x) * c.k <= 412);
});

test('all rooms share one scale on a phone, Saletta is whole', () => {
  const c = roomCamera(0, PHONE);
  assert.equal(c.k, roomCamera(2, PHONE).k);
  assert.ok((50 - c.x) * c.k >= 0 && (992 - c.x) * c.k <= 412);
});

test('all: the four outer walls are on screen', () => {
  const c = roomCamera('all', PHONE);
  assert.ok((50 - c.x) * c.k >= 0 && (2368 - c.x) * c.k <= 412);
  assert.ok((50 - c.y) * c.k >= 174 && (1586 - c.y) * c.k <= 740);
});

test('all on a tablet: the plan starts under the capsule, clear of the panel', () => {
  const area = { w: 1280, h: 800, top: 86, right: 340, bottom: 16, left: 16 };
  const c = roomCamera('all', area);
  assert.ok((50 - c.x) * c.k >= 16 && (2368 - c.x) * c.k <= 940);
  assert.ok(Math.abs((50 - c.y) * c.k - 90) < 0.001);
});

test('zoom keeps the point under the fingers', () => {
  const c = roomCamera(2, PHONE),
    z = zoomAt(c, 200, 400, 2, PHONE);
  assert.ok(Math.abs(c.x + 200 / c.k - (z.x + 200 / z.k)) < 1);
});

test('zoom stops at the whole plan and at 1.6 px per centimeter', () => {
  const c = roomCamera(2, PHONE);
  assert.equal(zoomAt(c, 200, 400, 100, PHONE).k, 1.6);
  assert.equal(zoomAt(c, 200, 400, 0.01, PHONE).k, roomCamera('all', PHONE).k);
});

test('pan follows the finger and keeps the plan in reach', () => {
  const c = roomCamera(2, PHONE);
  assert.ok(Math.abs(pan(c, 100, 0, PHONE).x - (c.x - 100 / c.k)) < 0.001);
  const far = pan(c, 100000, 100000, PHONE);
  assert.ok(Math.abs((50 - far.x) * far.k - 4) < 0.001);
  assert.equal(far.y, c.y);
});

test('a table under the sheet is brought above it', () => {
  const area = { ...PHONE, bottom: 400 },
    c = reveal(roomCamera(2, PHONE), [1487, 1355, 410, 170], area);
  assert.ok((1525 - c.y) * c.k <= 492 && (1355 - c.y) * c.k >= 174);
});

test('a table already in the free area does not move the view', () => {
  const c = roomCamera(2, PHONE);
  assert.deepEqual(reveal(c, [1600, 800, 320, 170], PHONE), c);
});

test('a phone held sideways: the scale stays readable and the chosen room starts in the free area', () => {
  // Outer walls of each room at its top left, and a table next to that corner.
  const starts = [
    [50, 50, [280, 140, 80, 80]],
    [972, 50, [1080, 130, 320, 80]],
    [1432, 615, [1520, 700, 320, 80]],
  ];
  for (const [w, h] of [
    [892, 412],
    [740, 320],
  ]) {
    const area = { w, h, top: 136, right: 0, bottom: 152, left: 0 };
    assert.equal(roomCamera('all', area).k, 0.1);
    starts.forEach(([x, y, table], room) => {
      const c = roomCamera(room, area);
      assert.equal(c.k, 0.3, `${w}x${h}`);
      const sx = (x - c.x) * c.k;
      const sy = (y - c.y) * c.k;
      assert.ok(sx >= 0 && sx < w, `room ${room} left ${sx}`);
      assert.ok(sy >= 136 && sy <= h - 152, `room ${room} top ${sy} at ${w}x${h}`);
      const [tx, ty] = [(table[0] - c.x) * c.k, (table[1] - c.y) * c.k];
      assert.ok(tx >= 0 && tx < w && ty >= 136 && ty < h, `room ${room} table ${tx},${ty}`);
    });
  }
});
