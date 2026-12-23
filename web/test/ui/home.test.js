// What the person chose and what the app did, kept apart.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { atHome, chosen, panned, shownAt, START, stopped, viewOf, zoomed } from '../../src/ui/plan/home.js';

const ROOM = { x: 100, y: 200, k: 0.4 };
const AREA = { w: 400, h: 800, top: 100, right: 0, bottom: 300, left: 0 };
/** The point of the plan in the middle of the free part of AREA. */
const middle = ({ x, y, k }) => [x + 200 / k, y + 300 / k];

test('at the start the view is the one of the room', () => {
  assert.equal(viewOf(START, ROOM), ROOM);
});

test('the app shows something and goes back to home', () => {
  const to = { x: 0, y: 0, k: 0.2 };
  const state = shownAt(START, to);
  assert.equal(viewOf(state, ROOM), to);
  assert.equal(state.home, null);
  assert.equal(state.zooms, START.zooms);
  assert.equal(viewOf(atHome(state), ROOM), ROOM);
});

test('a pinch makes its view home, whole', () => {
  const to = { x: 5, y: 6, k: 0.9 };
  const state = zoomed(shownAt(START, { x: 0, y: 0, k: 0.2 }), to);
  assert.equal(viewOf(state, ROOM), to);
  assert.equal(viewOf(atHome(state), ROOM), to);
  assert.equal(state.zooms, 1);
  assert.equal(state.glide, false);
});

test('a pan makes its view home when it has the scale of home', () => {
  const to = { x: 5, y: 6, k: ROOM.k };
  const state = panned(START, to, AREA, ROOM);
  assert.equal(viewOf(atHome(state), ROOM), to);
  assert.deepEqual([state.pans, state.zooms], [1, 0]);
});

test('a pan of a view the app has shrunk moves home, not its scale', () => {
  const to = { x: 5, y: 6, k: 0.2 };
  const state = panned(shownAt(START, { x: 0, y: 0, k: 0.2 }), to, AREA, ROOM);
  assert.equal(viewOf(state, ROOM), to, 'under the finger nothing changes size');
  assert.equal(state.home.k, ROOM.k);
  middle(state.home).forEach((v, i) => assert.ok(Math.abs(v - middle(to)[i]) < 1e-9, `${v}`));
  // The next step starts from the scale chosen before, not from the room's.
  const near = zoomed(START, { x: 0, y: 0, k: 1 });
  assert.equal(panned(shownAt(near, to), to, AREA, ROOM).home.k, 1);
});

test('a room button makes the room home again', () => {
  const state = chosen(zoomed(START, { x: 5, y: 6, k: 0.9 }));
  assert.equal(viewOf(state, ROOM), ROOM);
  assert.equal(state.zooms, 2);
});

test('a stopped glide stays where it is, and home is the same', () => {
  const to = { x: 1, y: 2, k: 0.3 };
  const state = stopped(zoomed(START, ROOM), to);
  assert.equal(viewOf(state), to);
  assert.equal(state.home, ROOM);
  assert.equal(state.glide, false);
});
