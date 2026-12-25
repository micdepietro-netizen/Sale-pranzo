// A table used by several groups is moved, turned, fixed and deleted as one.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initialState } from '../../src/state/defaults.js';
import { change, deleteSelected, drop, modify, moveTo, rotate } from '../../src/ui/actions/tables.js';
import { ctx, forgetHistory, rebuildFloor, refresh, undo } from '../../src/ui/context.js';

const table = (more) => ({ x: 1600, y: 800, sh: 'I', k: 2, a: 0, rot: 0, mir: 0, h: [1, 1], in: 1, p: null, ...more });
const res = [1, 2].map((id) => ({ id, n: 'G' + id, t: '20:00', p: 4 }));

/** Two records of one table, and another table. */
function start() {
  ctx.S = { ...initialState(), res, tables: [table({ p: 1, e: 1300 }), table({ p: 2, s: 1300 }), table({ x: 2000 })] };
  rebuildFloor();
  forgetHistory();
  ctx.sel = 1;
  refresh();
  ctx.refresh = refresh;
}

const places = () => ctx.S.tables.map((t) => [t.x, t.y, t.rot, t.k, !!t.lock, t.p]);
const before = () => {
  start();
  return places();
};

/** Both records as given, the other table as it was; "Annulla" then brings all back. */
function bothAre(was, expected) {
  const now = places();
  assert.deepEqual(now[0], [...expected, 1]);
  assert.deepEqual(now[1], [...expected, 2]);
  assert.deepEqual(now[2], was[2]);
  undo();
  assert.deepEqual(places(), was);
}

test('a drag moves every record of the table, and Annulla puts all back', () => {
  const was = before();
  const t = ctx.S.tables[1];
  const members = [ctx.S.tables[0], t];
  moveTo(1, 1650, 850, members);
  moveTo(1, 1700, 900, members);
  drop(t, [1600, 800], members);
  bothAre(was, [1700, 900, 0, 2, false]);
});

test('a step with the keys moves them all', () => {
  const was = before();
  change((t) => (t.x += 25));
  bothAre(was, [1625, 800, 0, 2, false]);
});

test('turned and lengthened together', () => {
  let was = before();
  rotate();
  const [x, y] = places()[1];
  bothAre(was, [x, y, 1, 2, false]);
  was = before();
  modify((t) => t.k++);
  const [x2, y2] = places()[1];
  bothAre(was, [x2, y2, 0, 3, false]);
});

test('fixed together', () => {
  start();
  change((t) => (t.lock = 1), false);
  assert.deepEqual(
    ctx.S.tables.map((t) => !!t.lock),
    [true, true, false],
  );
});

test('deleted together, and brought back together', () => {
  const was = before();
  deleteSelected();
  assert.deepEqual(places(), [was[2]]);
  undo();
  assert.deepEqual(places(), was);
});

test('the group and the heads are of one record alone', () => {
  start();
  change((t) => {
    t.p = null;
    t.h = [0, 0];
  });
  assert.deepEqual(
    ctx.S.tables.map((t) => [t.p, t.h]),
    [
      [1, [1, 1]],
      [null, [0, 0]],
      [null, [1, 1]],
    ],
  );
});

test('two equal tables on one place, on an evening without times, stay two', () => {
  start();
  ctx.S.tables = [table(), table()];
  ctx.sel = 1;
  refresh();
  change((t) => (t.x += 25));
  assert.deepEqual(
    ctx.S.tables.map((t) => t.x),
    [1600, 1625],
  );
  deleteSelected();
  assert.equal(ctx.S.tables.length, 2 - 1);
});

test('chosen seats stay of one record, and go from all of them when the sides are others', () => {
  start();
  const chosen = () => ctx.S.tables.slice(0, 2).map((t) => [t.manual, t.sides?.join()]);
  const l = { sh: 'L', k: 3, a: 2 };
  for (const t of ctx.S.tables.slice(0, 2)) Object.assign(t, l);
  Object.assign(ctx.S.tables[0], { manual: 1, sides: [1, 2, 3, 4, 5, 6], of: 1 });
  Object.assign(ctx.S.tables[1], { sides: [6, 5, 4, 3, 2, 1], of: 2 });
  refresh();
  const was = chosen();
  rotate();
  modify((t) => t.k++);
  assert.deepEqual(chosen(), was);
  // Down to one module an L is a line, with four sides.
  modify((t) => (t.k = 1));
  assert.deepEqual(chosen(), [
    [undefined, undefined],
    [undefined, undefined],
  ]);
  undo();
  assert.deepEqual(chosen(), was);
});
