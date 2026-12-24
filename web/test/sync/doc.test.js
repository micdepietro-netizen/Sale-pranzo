import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyOps,
  canonical,
  diff,
  emptyDoc,
  normalizeDoc,
  reservationsOf,
  tablesOf,
  toDoc,
  touched,
} from '../../src/sync/doc.js';

const state = () => ({
  tables: [{ id: 'a', x: 1 }, { x: 2 }],
  res: [
    { id: 5, n: 'Rossi' },
    { id: 2, n: 'Bianchi' },
  ],
  zones: [[75, 75, 210, 440]],
  p: { doors: 1, party: false, merge: undefined, seat: 45, dims: true },
});

test('canonical ignores key order and undefined values', () => {
  assert.equal(canonical({ b: 1, a: [1, { d: 2, c: null }] }), canonical({ a: [1, { c: null, d: 2 }], b: 1 }));
  assert.equal(canonical({ a: undefined, b: 1 }), '{"b":1}');
  assert.equal(canonical(undefined), 'null');
});

test('toDoc gives ids to new tables and copies everything', () => {
  const s = state();
  let n = 0;
  const d = toDoc(s, () => 'new' + ++n);
  assert.equal(s.tables[1].id, 'new1');
  assert.deepEqual(Object.keys(d.t), ['a', 'new1']);
  assert.deepEqual(d.ro, ['5', '2']);
  assert.deepEqual(d.m, { doors: true, party: false, merge: false, seat: 45 });
  assert.deepEqual(d.z, [[75, 75, 210, 440]]);
  d.t.a.x = 99;
  assert.equal(s.tables[0].x, 1, 'a copy');
});

test('reservations follow the order, tables sort by id', () => {
  const d = {
    ...emptyDoc(),
    r: { 1: { id: 1 }, 2: { id: 2 }, 3: { id: 3 } },
    ro: ['2', '1', '9', '2'],
    t: { b: { id: 'b' }, a: { id: 'a' } },
  };
  assert.deepEqual(
    reservationsOf(d).map((r) => r.id),
    [2, 1, 3],
  );
  assert.deepEqual(
    tablesOf(d).map((t) => t.id),
    ['a', 'b'],
  );
});

test('normalizeDoc fills the missing parts', () => {
  assert.deepEqual(normalizeDoc({ t: null, z: null }), emptyDoc());
  assert.deepEqual(normalizeDoc(undefined), emptyDoc());
});

test('diff finds only what changed, and applying it gives the target', () => {
  const a = toDoc(state(), () => 'b');
  const s = state();
  s.tables[0].x = 10;
  s.tables.splice(1, 1);
  s.tables.push({ id: 'c', x: 3 });
  s.res[1].n = 'Verdi';
  s.res.push({ id: 7, n: 'Neri' });
  s.zones = [];
  s.p.doors = false;
  const b = toDoc(s, () => 'x');
  const ops = diff(a, b);
  assert.deepEqual(
    ops.map((o) => [o.k, o.id ?? '']),
    [
      ['t', 'a'],
      ['t', 'b'],
      ['t', 'c'],
      ['r', '2'],
      ['r', '7'],
      ['z', ''],
      ['m', 'doors'],
    ],
  );
  assert.equal(ops[1].v, null, 'deleted table');
  assert.deepEqual(applyOps(a, ops), b);
  assert.deepEqual(diff(b, b), []);
});

test('diff sends the order only when the changes do not already give it', () => {
  const a = toDoc(state(), () => 'b');
  const s = state();
  s.res.reverse();
  const ops = diff(
    a,
    toDoc(s, () => 'b'),
  );
  assert.deepEqual(ops, [{ k: 'ro', v: ['2', '5'] }]);
  const added = state();
  added.res.unshift({ id: 9, n: 'Primo' });
  const ops2 = diff(
    a,
    toDoc(added, () => 'b'),
  );
  assert.deepEqual(
    ops2.map((o) => o.k),
    ['r', 'ro'],
    'a new reservation goes at the end on the server: the order follows',
  );
});

test('applyOps works like the server', () => {
  const d = applyOps(emptyDoc(), [
    { k: 'r', id: '1', v: { id: 1 } },
    { k: 'r', id: '2', v: { id: 2 } },
    { k: 'r', id: '1', v: { id: 1, n: 'x' } },
    { k: 'ro', v: 'not a list' },
    { k: 't', id: 'a', v: { id: 'a' } },
    { k: 'z', v: null },
    { k: 'm', id: 'doors', v: true },
    { k: 'm', id: 'stock', v: 3 },
    { k: 'm', id: 'stock', v: null },
    // As an earlier page sent them: ignored, like the server does.
    { k: 'm', v: { merge: true } },
    { k: 'unknown', v: 1 },
  ]);
  assert.deepEqual(d.ro, ['1', '2'], 'updating keeps the place');
  assert.deepEqual(d.z, []);
  assert.deepEqual(d.m, { doors: true });
  const e = applyOps(d, [
    { k: 'r', id: '1', v: null },
    { k: 't', id: 'a' },
  ]);
  assert.deepEqual(e.ro, ['2']);
  assert.deepEqual(e.t, {});
});

test('touched lists what the changes affect', () => {
  const w = touched([{ k: 't', id: 'a' }, { k: 'r', id: '1' }, { k: 'z' }, { k: 'mf' }, { k: 'x' }]);
  assert.deepEqual([[...w.t], [...w.r], w.ro, w.z, w.m], [['a'], ['1'], true, true, true]);
  const o = touched([{ k: 'ro' }]);
  assert.deepEqual([o.ro, o.z], [true, false]);
});
