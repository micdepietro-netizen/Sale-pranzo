// Owner's decision 57: opening an evening is one step of "Annulla", which brings
// back the whole evening of before.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { History } from '../../src/state/history.js';
import { initialState } from '../../src/state/defaults.js';
import { isChanged, saveEvening } from '../../src/state/evenings.js';
import { add, example, listFromPlan, remove, replace, setField } from '../../src/ui/actions/bookings.js';
import { open } from '../../src/ui/actions/evenings.js';
import { addAt, addZone } from '../../src/ui/actions/tables.js';
import { canUndo, ctx, forgetHistory, rebuildFloor, refresh, remember, undo, undoDrops } from '../../src/ui/context.js';

const res = (id, n) => ({ id, n, t: '20:30', p: 4, d: 120, r: '', sh: 'A' });
const table = (x, p = null) => ({ x, y: 1000, sh: 'I', k: 2, a: 0, rot: 0, mir: 0, h: [1, 1], in: 1, p });

/** All that an evening keeps, and whether it has unsaved changes. */
const onScreen = () => {
  const { name, opened, tables, res: list, zones, p } = ctx.S;
  return structuredClone({ name, opened, tables, list, zones, p, changed: isChanged(ctx.S) });
};

beforeEach(() => {
  ctx.history = new History();
  const s = { ...initialState(), tables: [table(1600, 1)], res: [res(1, 'Rossi')], zones: [] };
  s.name = 'B';
  Object.assign(s.p, { doors: true, party: true, merge: true, main: 120 });
  saveEvening(s, 'B');
  Object.assign(s.p, { doors: false, party: false, merge: false, main: 90 });
  Object.assign(s, { name: 'A', opened: 'A', tables: [table(1800, 2)], res: [res(2, 'Verdi')] });
  saveEvening(s, 'A');
  ctx.S = s;
  rebuildFloor();
  refresh();
});

test('undo, undo, undo: B before the change, A as it was left, A before the change', async () => {
  const before = onScreen();
  addZone([1500, 800, 100, 100]);
  ctx.S.res[0].n = 'Verdi bis';
  ctx.unplaced = [2];
  ctx.S.tables[0].p = null;
  ctx.refresh();
  const left = onScreen();
  assert.equal(left.changed, true);
  await open('B');
  const b = onScreen();
  assert.equal(b.name, 'B');
  ctx.S.p.dims = false;
  assert.ok(addAt(2000, 1200));

  undo();
  assert.deepEqual(onScreen(), { ...b, p: { ...b.p, dims: false } });
  undo();
  // What only changes the drawing stays: an evening does not keep it.
  assert.deepEqual(onScreen(), { ...left, p: { ...left.p, dims: false } });
  assert.deepEqual(ctx.unplaced, [2]);
  // The floor of A again: its doors are closed.
  assert.equal(ctx.S.p.doors, false);
  undo();
  assert.deepEqual(ctx.S.zones, before.zones);
  assert.equal(canUndo.value, false);
});

test('"Annulla" of an opening takes back only what an evening keeps', async () => {
  const before = structuredClone(ctx.S.p);
  await open('B');
  Object.assign(ctx.S.p, { chair: 60, side: 50, comfort: 'comodo', rows: false, dims: false, wall: false });
  undo();
  assert.deepEqual(ctx.S.p, { ...before, dims: false, wall: false });
});

test('"Annulla" of an opening brings back date, limits and times, also the missing ones', async () => {
  Object.assign(ctx.S.sim, { date: '2026-12-31', stock: 12, reset: 15 });
  await open('B');
  assert.deepEqual(['date' in ctx.S.sim, ctx.S.sim.stock, ctx.S.sim.reset], [false, 12, 20]);
  undo();
  assert.deepEqual([ctx.S.sim.date, ctx.S.sim.stock, ctx.S.sim.reset], ['2026-12-31', 12, 15]);
  delete ctx.S.sim.date;
  delete ctx.S.sim.stock;
  Object.assign(ctx.S.sim, { date: '2027-01-01', stock: 3 });
  saveEvening(ctx.S, 'C');
  delete ctx.S.sim.date;
  delete ctx.S.sim.stock;
  await open('C');
  undo();
  assert.deepEqual(['date' in ctx.S.sim, 'stock' in ctx.S.sim], [false, false]);
});

test('an evening that was never saved comes back as it was', async () => {
  delete ctx.S.opened;
  ctx.S.name = 'Nuova';
  const before = onScreen();
  await open('B');
  undo();
  assert.deepEqual(onScreen(), before);
});

test('a new list, pasted, made up or taken from the plan, is one step too', () => {
  for (const act of [
    () => replace([res(9, 'Neri')]),
    () => example({ n: 3, mode: 'turni', m: [1, 0, 0, 0], seed: 1 }),
    () => listFromPlan(),
  ]) {
    const before = onScreen();
    act();
    assert.notDeepEqual(ctx.S.res, before.list);
    // What only changes the drawing is not part of the step.
    ctx.S.p.dims = false;
    undo();
    assert.deepEqual(onScreen(), { ...before, p: { ...before.p, dims: false } });
    ctx.S.p.dims = before.p.dims;
    assert.equal(canUndo.value, false);
  }
});

test('one call empties the history', async () => {
  await open('B');
  forgetHistory();
  assert.equal(canUndo.value, false);
  undo();
  assert.equal(ctx.S.name, 'B');
});

// Owner's decision 59: "Annulla" asks before it drops changes to the
// reservations made after an opening or a new list.
const lists = {
  paste: () => replace([res(9, 'Neri')]),
  example: () => example({ n: 3, mode: 'turni', m: [1, 0, 0, 0], seed: 1 }),
  'list from the plan': () => listFromPlan(),
};

test('an opening drops nothing until a reservation changes', async () => {
  await open('B');
  assert.equal(undoDrops(), null);
  // Tables make their own steps.
  assert.ok(addAt(2000, 1200));
  assert.equal(undoDrops(), null);
  undo();
  setField(1, 'n', 'Rossi bis');
  assert.deepEqual(undoDrops(), { name: 'A' });
  setField(1, 'n', 'Rossi');
  assert.equal(undoDrops(), null);
});

test('a reservation added after an opening would be dropped', async () => {
  await open('B');
  add();
  assert.deepEqual(undoDrops(), { name: 'A' });
  undo();
  assert.equal(ctx.S.name, 'A');
});

test('a deletion is a step of its own, taken back before the opening', async () => {
  await open('B');
  remove(1);
  assert.equal(undoDrops(), null);
  undo();
  assert.deepEqual([ctx.S.name, ctx.S.res.map((r) => r.n)], ['B', ['Rossi']]);
  undo();
  assert.equal(ctx.S.name, 'A');
});

test('a new list is a list of the same evening, with no name to say', () => {
  for (const [what, act] of Object.entries(lists)) {
    act();
    assert.equal(undoDrops(), null, what);
    setField(ctx.S.res[0].id, 'p', 11);
    assert.deepEqual(undoDrops(), {}, what);
    undo();
  }
});

test('each step is judged by the list it left, also under later steps', async () => {
  await open('B');
  setField(1, 'p', 7);
  replace([res(9, 'Neri')]);
  // Nothing changed since the paste.
  assert.equal(undoDrops(), null);
  undo();
  assert.deepEqual(undoDrops(), { name: 'A' });
});

test('a step of tables or zones only never drops reservations', () => {
  remember();
  setField(2, 'p', 7);
  assert.equal(undoDrops(), null);
  addZone([1500, 800, 100, 100]);
  setField(2, 'p', 8);
  assert.equal(undoDrops(), null);
  forgetHistory();
  assert.equal(undoDrops(), null);
});
