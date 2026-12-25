// Without a server, "Annulla" of a step takes back what that step changed, and
// nothing done since.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { History } from '../../src/state/history.js';
import { initialState } from '../../src/state/defaults.js';
import { saveEvening } from '../../src/state/evenings.js';
import { place } from '../../src/ui/actions/arrange.js';
import { add, remove, replace, setField } from '../../src/ui/actions/bookings.js';
import { save, saveCopy } from '../../src/ui/actions/evenings.js';
import { recordsOf } from '../../src/ui/actions/records.js';
import { ctx, rebuildFloor, refresh, remember, rememberList, undo, undoDrops } from '../../src/ui/context.js';

const res = (id, n) => ({ id, n, t: '20:30', p: 4, d: 120, r: '', sh: 'A' });
const table = (x, p = null) => ({ x, y: 1000, sh: 'I', k: 2, a: 0, rot: 0, mir: 0, h: [1, 1], in: 1, p });

beforeEach(() => {
  ctx.history = new History();
  ctx.S = { ...initialState(), tables: [table(1600, 1)], res: [res(1, 'Rossi')], zones: [], nid: 2 };
  rebuildFloor();
  refresh();
});

/** As "Arrivato" and "Fatto": the step is remembered, then written. */
function step(write) {
  const done = rememberList();
  write();
  done();
  ctx.refresh();
}

test('a reservation added or changed afterwards stays', () => {
  step(() => {
    ctx.S.res[0].arr = 1230;
    ctx.S.tables = [{ ...ctx.S.tables[0], done: true }];
  });
  add();
  setField(1, 'n', 'Rossi bis');
  assert.equal(undoDrops(), null, 'nothing is lost, nothing is asked');
  undo();
  assert.deepEqual(
    ctx.S.res.map((r) => [r.n, r.arr]),
    [
      ['Rossi bis', undefined],
      [ctx.S.res[1].n, undefined],
    ],
  );
  assert.deepEqual(ctx.S.tables, [table(1600, 1)]);
});

test('tables put by a step go, and those it took away come back', () => {
  step(() => (ctx.S.tables = [table(1800, 1)]));
  undo();
  assert.deepEqual(ctx.S.tables, [table(1600, 1)]);
});

test('after a copy is saved, "Annulla" puts on it nothing done on the original', async () => {
  for (const copy of [() => save('Copia'), () => saveCopy('Copia', '2026-12-31')]) {
    ctx.history = new History();
    Object.assign(ctx.S, { name: 'A', opened: 'A', scen: {}, tables: [table(1600, 1)], res: [res(1, 'Rossi')] });
    saveEvening(ctx.S, 'A');
    // A table moved, and a group marked.
    remember();
    ctx.S.tables = [table(1800, 1)];
    ctx.refresh();
    step(() => (ctx.S.res[0].r = 'arrivato'));
    await copy();
    const made = structuredClone([ctx.S.tables, ctx.S.res]);
    undo();
    undo();
    assert.equal(ctx.S.name, 'Copia');
    assert.deepEqual([ctx.S.tables, ctx.S.res], made);
  }
});

test('naming an evening that was saved nowhere is not a copy: "Annulla" stays', async () => {
  ctx.S.scen = {};
  remember();
  ctx.S.tables = [table(1800, 1)];
  ctx.refresh();
  await save('Cena');
  undo();
  assert.deepEqual(ctx.S.tables, [table(1600, 1)]);
});

test('a booking deleted comes back with its table, and nobody else loses one', () => {
  Object.assign(ctx.S, { res: [res(1, 'Rossi'), res(2, 'Verdi')], tables: [table(1600), table(1800)] });
  // Seated by a step of before, as "Disponi i tavoli" does.
  remember();
  ctx.S.tables = [table(1600, 1), table(1800, 2)];
  ctx.refresh();
  remove(1);
  assert.equal(undoDrops(), null);
  undo();
  assert.deepEqual(ctx.S.res.map((r) => r.n).sort(), ['Rossi', 'Verdi']);
  assert.deepEqual(
    ctx.S.tables.map((t) => t.p),
    [1, 2],
  );
});

test('a step with nothing left to take back is not passed to one that puts all the tables back', () => {
  remember();
  ctx.S.tables = [table(1800, 1)];
  ctx.refresh();
  step(() => (ctx.S.res[0].r = 'R'));
  setField(1, 'r', '');
  undo();
  assert.deepEqual(ctx.S.tables, [table(1800, 1)]);
  undo();
  assert.deepEqual(ctx.S.tables, [table(1600, 1)]);
});

/** Nine modules in line with 22 seats chosen for group p. */
const tight = (p) => ({ ...table(1540, p), k: 9, y: 900, manual: 1, sides: [11, 11, 0, 0], of: p });
const seats = () => [...ctx.S.tables].sort((a, b) => a.y - b.y).map((t) => [t.p, t.manual, t.sides?.length, t.of]);

test('a table taken from its group has the normal seats, one step of "Annulla"', () => {
  for (const write of [() => remove(1), () => replace([res(9, 'Neri')])]) {
    ctx.S.tables = [tight(1), tight(null)];
    ctx.S.tables[1].y = 1300;
    refresh();
    const was = seats();
    write();
    assert.deepEqual(seats(), [
      [null, undefined, undefined, undefined],
      // Chosen on the free table: they wait for the first group put there.
      [null, 1, 4, null],
    ]);
    undo();
    assert.deepEqual(seats(), was);
  }
});

test('a plan for a group removed meanwhile leaves its table with the normal seats', () => {
  const none = [null, undefined, undefined, undefined];
  const [out] = recordsOf([tight(7)]);
  assert.deepEqual([out.p, out.manual, out.sides, out.of], none);
  place([tight(7)]);
  assert.deepEqual(seats(), [none]);
});
