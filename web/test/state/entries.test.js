import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initialState } from '../../src/state/defaults.js';
import { cleanReservation, cleanTable, complete, entryOf, readEntries, writeEntries } from '../../src/state/entries.js';

test('the entries of a state: every setting of the layout, none of the drawing', () => {
  const s = initialState();
  assert.deepEqual(readEntries(s), {
    maxMoves: 4,
    chair: 45,
    seat: 45,
    side: 35,
    wallc: 30,
    main: 90,
    frow: 45,
    fside: 30,
    comfort: 'compatto',
    rows: true,
    order: 'QRS',
    reset: 20,
    open: '19:30',
    last: '22:30',
    close: '23:30',
  });
  Object.assign(s.sim, { date: '2026-12-31', stock: 0 });
  assert.deepEqual([readEntries(s).date, readEntries(s).stock], ['2026-12-31', 0]);
});

test('a bad value counts as missing', () => {
  const bad = {
    date: ['2026-02-30', '31/12/2026', 20261231, ''],
    stock: [-1, 1.5, 1000, '', 'x', true, null],
    maxMoves: [-1, 2.5, 100],
    chair: [-5, 501, NaN, Infinity, 'large', []],
    comfort: ['x'],
    rows: ['yes', 0],
    order: ['QQQ', 'QR', 'QRSQ'],
    reset: [-1, 241],
    open: ['25:00', '', 'soon'],
  };
  for (const [key, values] of Object.entries(bad))
    for (const v of values) assert.equal(entryOf({ [key]: v }, key), undefined, `${key} ${String(v)}`);
  assert.deepEqual(
    [entryOf({ open: '9' }, 'open'), entryOf({ reset: '15' }, 'reset'), entryOf({ date: '2028-02-29' }, 'date')],
    ['09:00', 15, '2028-02-29'],
  );
});

test('written: what is there; kept: what is not, unless asked to drop it', () => {
  const s = initialState();
  Object.assign(s.sim, { date: '2026-12-31', stock: 30 });
  assert.equal(writeEntries(s, { chair: 50, reset: 'x' }), true);
  assert.deepEqual([s.p.chair, s.sim.reset, s.sim.stock, s.sim.date], [50, 20, 30, '2026-12-31']);
  assert.equal(writeEntries(s, { stock: 20 }, ['date', 'stock']), false, 'no setting of the rooms');
  assert.deepEqual([s.sim.stock, 'date' in s.sim], [20, false]);
});

test('only an evening written with the entries says which entries it leaves out', () => {
  assert.equal(complete(readEntries(initialState())), true);
  assert.equal(complete({ doors: true, party: false, merge: false }), false);
  assert.equal(complete({ chair: 45 }), false);
  assert.equal(complete(undefined), false);
});

test('times of tables and reservations are checked', () => {
  assert.deepEqual(cleanTable({ x: 1, s: 1200, e: 1500 }), { x: 1, s: 1200, e: 1500 });
  assert.deepEqual(cleanTable({ x: 1, s: 'x', e: 1500 }), { x: 1, e: 1500 });
  assert.deepEqual(cleanTable({ x: 1, s: 1500, e: 1500 }), { x: 1 }, 'a table that never stands');
  assert.deepEqual(cleanTable({ s: 1200, done: true }), { s: 1200, done: true });
  for (const bad of [{ done: true }, { s: 'x', done: true }]) assert.deepEqual(cleanTable(bad), {});
  assert.deepEqual(cleanTable({ s: 1200, done: 'yes' }), { s: 1200 });
  assert.deepEqual(cleanTable({ brought: 1200, carried: true }), { brought: 1200, carried: true });
  for (const bad of [{ carried: true }, { brought: 'x', carried: true }]) assert.deepEqual(cleanTable(bad), {});
  assert.deepEqual(cleanTable({ brought: 1200, carried: 'yes' }), { brought: 1200 });
  assert.deepEqual(cleanReservation({ arr: -1, left: 3000 }), {});
  assert.deepEqual(cleanReservation({ arr: 1500, left: 1550 }), { arr: 1500, left: 1550 });
});
