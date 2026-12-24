// What the person chose and what the app did, kept apart.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { atHome, chosen, lifted, panned, shownAt, START, stopped, viewOf, zoomed } from '../../src/ui/plan/home.js';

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

test('a view asked for is home, and the app goes there smoothly', () => {
  const view = { x: 5, y: 6, k: 0.9 };
  const state = chosen(shownAt(START, { x: 1, y: 2, k: 0.5 }), view);
  assert.deepEqual([state.home, state.at, state.zooms, state.glide], [view, null, 1, true]);
  assert.equal(atHome(state).home, view);
});

test('a stopped glide stays where it is, and home is the same', () => {
  const to = { x: 1, y: 2, k: 0.3 };
  const state = stopped(zoomed(START, ROOM), to);
  assert.equal(viewOf(state), to);
  assert.equal(state.home, ROOM);
  assert.equal(state.glide, false);
});

/** A glide towards going, stopped half way at the scale 0.2. */
const halfway = (going) => {
  const at = stopped(going, { x: 0, y: 0, k: 0.2 });
  return { going, at };
};
const WHERE = { area: AREA, room: ROOM };

test('a finger that did nothing lets the glide go on', () => {
  const going = atHome(START);
  const stop = halfway(going);
  assert.deepEqual(lifted(stop.at, stop, stop.at.at, WHERE), { ...going, glide: true });
});

test('a pan that stopped a glide home ends at home, at the place it was left', () => {
  const stop = halfway(atHome(START));
  const view = { x: 50, y: 60, k: 0.2 };
  const state = lifted(panned(stop.at, view, AREA, ROOM), stop, view, WHERE);
  assert.equal(state.at, null);
  assert.equal(viewOf(state, ROOM).k, ROOM.k);
  middle(viewOf(state, ROOM)).forEach((v, i) => assert.ok(Math.abs(v - middle(view)[i]) < 1e-9, `${v}`));
});

test('a pan that stopped a glide to a table ends at the scale of the table', () => {
  const stop = halfway(shownAt(START, { x: 0, y: 0, k: 0.3 }));
  const view = { x: 50, y: 60, k: 0.2 };
  const state = lifted(panned(stop.at, view, AREA, ROOM), stop, view, WHERE);
  assert.equal(state.at.k, 0.3);
  assert.equal(state.home.k, ROOM.k);
  middle(state.at).forEach((v, i) => assert.ok(Math.abs(v - middle(view)[i]) < 1e-9, `${v}`));
});

test('a drop after a stopped glide keeps the table where it is and in sight', () => {
  const stop = halfway(atHome(START));
  const table = [400, 800, 100, 100];
  const state = lifted(stop.at, stop, stop.at.at, { ...WHERE, table });
  const { x, y, k } = state.at;
  assert.equal(k, ROOM.k);
  // The middle of the table was at 90, 170 on the screen.
  assert.deepEqual([(450 - x) * k, (850 - y) * k].map(Math.round), [90, 170]);
});

test('a pinch that stopped a glide keeps its scale', () => {
  const stop = halfway(atHome(START));
  const state = zoomed(stop.at, { x: 1, y: 1, k: 0.8 });
  assert.equal(lifted(state, stop, state.home, WHERE), state);
});
