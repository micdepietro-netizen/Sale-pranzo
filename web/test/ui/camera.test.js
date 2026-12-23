import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bringIn, limit, pan, reveal, roomCamera, uncover, zoomAt } from '../../src/ui/plan/camera.js';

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

/** Part of the free area that lies on the building. */
function onBuilding({ x, y, k }, a) {
  const view = [x + a.left / k, y + a.top / k, x + (a.w - a.right) / k, y + (a.h - a.bottom) / k];
  const rooms = [
    [50, 50, 972, 540],
    [972, 50, 2368, 665],
    [1432, 665, 2368, 1586],
  ];
  let sum = 0;
  for (const [l, t, r, b] of rooms) {
    const w = Math.min(view[2], r) - Math.max(view[0], l);
    const h = Math.min(view[3], b) - Math.max(view[1], t);
    sum += Math.max(0, w) * Math.max(0, h);
  }
  return sum / ((view[2] - view[0]) * (view[3] - view[1]));
}

test('pan follows the finger', () => {
  const c = roomCamera(2, PHONE);
  const moved = pan(c, 100, -40, PHONE);
  assert.ok(Math.abs(moved.x - (c.x - 100 / c.k)) < 0.001);
  assert.ok(Math.abs(moved.y - (c.y + 40 / c.k)) < 0.001);
});

test('a quarter of the free area always shows the building', () => {
  const home = roomCamera(2, PHONE);
  const zoomed = zoomAt(home, 200, 400, 3, PHONE);
  for (const from of [home, zoomed]) {
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [-1, -1],
      [1, -1],
      [-1, 1],
    ]) {
      const far = pan(from, dx * 1e5, dy * 1e5, PHONE);
      assert.ok(onBuilding(far, PHONE) >= 0.24, `${from.k} ${dx},${dy}: ${onBuilding(far, PHONE)}`);
    }
  }
});

test('zooming into the empty corner under Saletta keeps the building in view', () => {
  const all = roomCamera('all', PHONE);
  const corner = zoomAt(all, (300 - all.x) * all.k, (1300 - all.y) * all.k, 100, PHONE);
  assert.ok(onBuilding(corner, PHONE) >= 0.24, String(onBuilding(corner, PHONE)));
});

test('a sideways drag past the limit does not move the view up or down', () => {
  const c = roomCamera(2, PHONE);
  assert.equal(pan(c, 1e5, 0, PHONE).y, c.y);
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

test('a view moved to the limit is limited again when the area shrinks', () => {
  const far = pan(roomCamera(2, PHONE), 0, 1e5, PHONE);
  const shorter = { ...PHONE, h: 560 };
  assert.ok(onBuilding(far, shorter) < 0.2, 'the case needs a view left outside');
  assert.ok(onBuilding(limit(far, shorter), shorter) >= 0.23);
});

test('with under 120 px of free height the limit counts the whole screen', () => {
  const low = { ...PHONE, h: 420 };
  const whole = { ...low, top: 0, bottom: 0 };
  for (const dy of [1e5, -1e5]) {
    const far = pan(roomCamera(2, low), 0, dy, low);
    assert.ok(onBuilding(far, whole) >= 0.23, String(onBuilding(far, whole)));
  }
});

test('a pan never moves the view more than the finger did', () => {
  const home = roomCamera(2, PHONE);
  // At the limit, outside it, and in the empty corner under Saletta.
  const views = [pan(home, 1e5, 1e5, PHONE), { x: 3000, y: 2000, k: 0.36 }, { x: -200, y: 500, k: 1 }];
  for (const from of views) {
    for (const [dx, dy] of [
      [10, 0],
      [-10, 0],
      [0, 10],
      [0, -10],
      [10, -10],
      [-10, 10],
    ]) {
      const to = pan(from, dx, dy, PHONE);
      const across = (from.x - to.x) * from.k;
      const down = (from.y - to.y) * from.k;
      for (const [moved, finger] of [
        [across, dx],
        [down, dy],
      ]) {
        assert.ok(moved >= Math.min(0, finger) - 1e-6 && moved <= Math.max(0, finger) + 1e-6, `${moved} for ${finger}`);
      }
    }
  }
});

test('bringing tables in: nothing moves when seen, it moves when out, it zooms out when too large', () => {
  const at = roomCamera(2, PHONE);
  const inside = ([x, y, w, h], c) =>
    (x - c.x) * c.k >= PHONE.left &&
    (x + w - c.x) * c.k <= PHONE.w - PHONE.right &&
    (y - c.y) * c.k >= PHONE.top &&
    (y + h - c.y) * c.k <= PHONE.h - PHONE.bottom;
  const seen = [1600, 800, 200, 100];
  assert.equal(bringIn(at, seen, PHONE), at);
  const left = [100, 100, 200, 100];
  const moved = bringIn(at, left, PHONE);
  assert.equal(moved.k, at.k);
  assert.ok(inside(left, moved), JSON.stringify(moved));
  const wide = [100, 100, 2200, 1400];
  const zoomed = bringIn(at, wide, PHONE);
  assert.ok(zoomed.k < at.k);
  assert.ok(inside(wide, zoomed), JSON.stringify(zoomed));
});

test('uncover takes rectangles that change with the scale', () => {
  const area = { w: 400, h: 800, top: 0, right: 0, bottom: 0, left: 0 };
  const cam = { x: 1600, y: 800, k: 1 };
  // A label of 40 pixels at the right of the table, at any scale.
  const rects = (k) => [
    [1700, 1000, 400, 80],
    [2100, 1000, 40 / k, 80],
  ];
  const to = uncover(cam, rects, [0, 0, 400, 800], [], area);
  assert.ok(to.k < 1);
  assert.ok((2100 - to.x) * to.k + 40 <= 400);
});
