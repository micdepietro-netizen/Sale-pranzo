import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyView, nextReservationId } from '../../src/sync/apply.js';
import { emptyDoc, touched } from '../../src/sync/doc.js';

const state = () => ({
  tables: [
    { id: 'a', x: 1 },
    { id: 'b', x: 2 },
  ],
  res: [{ id: 1, n: 'Rossi' }],
  zones: [],
  nid: 2,
  p: { doors: false, party: false, merge: false, seat: 45 },
});
const view = () => ({
  ...emptyDoc(),
  t: { a: { id: 'a', x: 10 }, c: { id: 'c', x: 3 } },
  r: { 1: { id: 1, n: 'Rossi' }, 5: { id: 5, n: 'Neri' } },
  ro: ['5', '1'],
  z: [[1, 2, 3, 4]],
  m: { doors: true, party: false, merge: false },
});

test('only the touched tables change, in place', () => {
  const S = state();
  const b = S.tables[1];
  const changed = applyView(
    S,
    view(),
    touched([
      { k: 't', id: 'a' },
      { k: 't', id: 'c' },
    ]),
  );
  assert.equal(changed, false);
  assert.deepEqual(S.tables, [{ id: 'a', x: 10 }, b, { id: 'c', x: 3 }]);
  assert.equal(S.tables[1], b, 'untouched table is the same object');
  assert.deepEqual(S.res, [{ id: 1, n: 'Rossi' }]);
});

test('a table deleted elsewhere disappears; one already gone is ignored', () => {
  const S = state();
  applyView(
    S,
    view(),
    touched([
      { k: 't', id: 'b' },
      { k: 't', id: 'zz' },
    ]),
  );
  assert.deepEqual(
    S.tables.map((t) => t.id),
    ['a'],
  );
});

test('reservations, zones and settings', () => {
  const S = state();
  const changed = applyView(S, view(), touched([{ k: 'r', id: '5' }, { k: 'z' }, { k: 'm' }]));
  assert.equal(changed, true);
  assert.deepEqual(
    S.res.map((r) => r.id),
    [5, 1],
  );
  assert.deepEqual(S.zones, [[1, 2, 3, 4]]);
  assert.equal(S.p.doors, true);
  assert.equal(S.p.seat, 45, 'spacing stays per device');
  assert.equal(applyView(S, view(), touched([{ k: 'm' }])), false, 'same settings: nothing changed');
});

test('everything at once', () => {
  const S = state();
  assert.equal(applyView(S, view(), null), true);
  assert.deepEqual(
    S.tables.map((t) => t.id),
    ['a', 'c'],
  );
  assert.deepEqual(
    S.res.map((r) => r.id),
    [5, 1],
  );
});

test('next reservation id', () => {
  assert.equal(nextReservationId(state()), 2);
  assert.equal(nextReservationId({ nid: 1, res: [{ id: 9 }] }), 10);
  assert.equal(nextReservationId({ res: [] }), 1);
});
