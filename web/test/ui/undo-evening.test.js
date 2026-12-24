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
  ctx.S.p.main = 100;
  assert.ok(addAt(2000, 1200));

  undo();
  assert.deepEqual(onScreen(), { ...b, p: { ...b.p, main: 100 } });
  undo();
  // The space changed after the opening stays: an evening does not keep it.
  assert.deepEqual(onScreen(), { ...left, p: { ...left.p, main: 100 } });
  assert.deepEqual(ctx.unplaced, [2]);
  // The floor of A again: its doors are closed.
  assert.equal(ctx.S.p.doors, false);
  undo();
  assert.deepEqual(ctx.S.zones, before.zones);
  assert.equal(canUndo.value, false);
});

test('"Annulla" of an opening takes back only what an evening keeps', async () => {
  const { doors, party, merge } = ctx.S.p;
  await open('B');
  const changed = { main: 100, side: 50, comfort: 'comodo', rows: false, dims: false };
  Object.assign(ctx.S.p, changed, { doors: !doors, merge: !merge });
  undo();
  assert.deepEqual(ctx.S.p, { ...ctx.S.p, ...changed, doors, party, merge });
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
    // Spacing is not part of the step.
    ctx.S.p.main = 100;
    undo();
    assert.deepEqual(onScreen(), { ...before, p: { ...before.p, main: 100 }, changed: before.changed });
    ctx.S.p.main = before.p.main;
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

test('a reservation added or deleted after an opening would be dropped', async () => {
  for (const act of [() => add(), () => remove(1)]) {
    await open('B');
    act();
    assert.deepEqual(undoDrops(), { name: 'A' });
    undo();
    assert.equal(ctx.S.name, 'A');
  }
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
