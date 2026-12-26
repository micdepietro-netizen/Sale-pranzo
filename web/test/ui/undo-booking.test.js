// "Annulla" takes back what was written in the panel of a booking.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { History } from '../../src/state/history.js';
import { initialState } from '../../src/state/defaults.js';
import { add, flushCount, setCount, setField } from '../../src/ui/actions/bookings.js';
import * as context from '../../src/ui/context.js';

const res = (id, n) => ({ id, n, t: '20:30', p: 4, d: 120, r: '', sh: 'A' });
const table = (x, p = null) => ({ x, y: 1000, sh: 'I', k: 2, a: 0, rot: 0, mir: 0, h: [1, 1], in: 1, p });

beforeEach(() => {
  forgetHistory();
  ctx.history = new History();
  ctx.S = { ...initialState(), tables: [table(1600, 1)], res: [res(1, 'Rossi')], zones: [], nid: 2 };
  rebuildFloor();
  refresh();
});

const { canUndo, ctx, forgetHistory, rebuildFloor, refresh, remember, undo, undoDrops } = context;
const rossi = () => ctx.S.res.find((r) => r.id === 1);

/** As seating.write, which cannot be loaded here. */
function write(tables, visit) {
  const done = context.rememberBooking(visit);
  ctx.S.tables = tables;
  done();
  ctx.refresh();
}

test('every field of one visit goes back with one press', () => {
  const visit = {};
  setField(1, 'n', 'Rossi bis', visit);
  setField(1, 't', '21:00', visit);
  for (const p of [5, 6, 7]) setCount(1, 'p', p, visit);
  setCount(1, 'd', 150, visit);
  setCount(1, 'tv', 2, visit);
  setField(1, 'r', 'S', visit);
  setField(1, 'cap', 'si', visit);
  setField(1, 'sh', 'L', visit);
  flushCount();
  assert.equal(undoDrops(), null);
  undo();
  assert.deepEqual(rossi(), res(1, 'Rossi'));
  assert.equal(canUndo.value, false);
});

test('the table written on leaving goes back with the people', () => {
  const visit = {};
  setCount(1, 'p', 10, visit);
  flushCount();
  write([table(1800, 1)], visit);
  undo();
  assert.equal(rossi().p, 4);
  assert.deepEqual(ctx.S.tables, [table(1600, 1)]);
});

test('two visits are two steps, and a step of the plan between them is kept', () => {
  setCount(1, 'p', 6, {});
  flushCount();
  remember();
  ctx.S.tables = [table(1800, 1)];
  ctx.refresh();
  setCount(1, 'p', 8, {});
  flushCount();
  undo();
  assert.deepEqual([rossi().p, ctx.S.tables[0].x], [6, 1800]);
  undo();
  assert.deepEqual([rossi().p, ctx.S.tables[0].x], [6, 1600]);
  undo();
  assert.equal(rossi().p, 4);
});

test('a booking added after the change stays', () => {
  const visit = {};
  setCount(1, 'p', 6, visit);
  add();
  flushCount();
  write([table(1800, 1)], visit);
  undo();
  assert.equal(ctx.S.res.length, 2);
  assert.equal(rossi().p, 4);
});

test('what the other device changed between two presses of one visit stays', () => {
  const visit = {};
  setCount(1, 'p', 5, visit);
  flushCount();
  Object.assign(rossi(), { d: 150, p: 8 });
  refresh();
  setCount(1, 'p', 9, visit);
  flushCount();
  undo();
  assert.deepEqual([rossi().p, rossi().d], [8, 150]);
});

test('a value written and put back leaves no step', () => {
  remember();
  ctx.S.tables = [table(1800, 1)];
  refresh();
  const visit = {};
  setCount(1, 'p', 5, visit);
  setCount(1, 'p', 4, visit);
  flushCount();
  undo();
  assert.equal(ctx.S.tables[0].x, 1600);
  assert.equal(canUndo.value, false);
});

test('what was said of a group added later stays', () => {
  setCount(1, 'p', 5, {});
  flushCount();
  const id = add();
  ctx.unplaced = [id];
  refresh();
  undo();
  assert.deepEqual(ctx.unplaced, [id]);
});
