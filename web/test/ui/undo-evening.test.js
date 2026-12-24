// Owner's decision 57: opening an evening is one step of "Annulla", which brings
// back the whole evening of before.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { History } from '../../src/state/history.js';
import { initialState } from '../../src/state/defaults.js';
import { isChanged, saveEvening } from '../../src/state/evenings.js';
import { example, listFromPlan, replace } from '../../src/ui/actions/bookings.js';
import { open } from '../../src/ui/actions/evenings.js';
import { addAt, addZone } from '../../src/ui/actions/tables.js';
import { canUndo, ctx, forgetHistory, rebuildFloor, refresh, undo } from '../../src/ui/context.js';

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
  assert.deepEqual(onScreen(), left);
  assert.deepEqual(ctx.unplaced, [2]);
  // The floor of A again: its doors are closed.
  assert.equal(ctx.S.p.doors, false);
  undo();
  assert.deepEqual(ctx.S.zones, before.zones);
  assert.equal(canUndo.value, false);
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
