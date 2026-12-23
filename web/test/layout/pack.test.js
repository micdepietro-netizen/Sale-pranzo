import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze } from '../../src/checks/analyze.js';
import { packParties, partiesOf, roughCapacity } from '../../src/layout/pack.js';
import { roomGroup } from '../../src/plan/rules.js';
import { roomOfTable } from '../../src/tables/place.js';
import { makeEnv, table } from '../helpers.js';

const res = (id, p, extra = {}) => ({ id, n: 'G' + id, t: '20:30', p, d: 120, r: '', sh: 'A', ...extra });

async function pack(reservations, tables = [], overrides = {}, hooks = {}) {
  const env = makeEnv({ zones: [[75, 75, 210, 440]], ...overrides }, reservations);
  const out = await packParties(reservations, tables, env, hooks);
  return { ...out, env, a: analyze(out.tables, env) };
}

test('partiesOf: biggest tables first, rooms and requested table count', () => {
  const list = partiesOf([res(1, 4), res(2, 0), res(3, 20, { tv: 2 }), res(4, 12, { r: 'Q' })]);
  assert.deepEqual(
    list.map((q) => [q.id, q.tv, q.room]),
    [
      [4, 1, 2],
      [3, 2, -1],
      [1, 1, -1],
    ],
  );
});

test('roughCapacity: one seat per 0.9 m², minus free zones', () => {
  assert.equal(Math.round(roughCapacity([0], [])), 44);
  assert.equal(Math.round(roughCapacity([0], [[75, 75, 210, 440]])), 33);
});

test('three groups get one table each, Quadrata first, no warnings', async () => {
  const progress = [];
  const { tables, missing, split, a, env } = await pack(
    [res(1, 6), res(2, 10), res(3, 4)],
    [],
    {},
    { progress: (f) => progress.push(f) },
  );
  assert.deepEqual(missing, []);
  assert.deepEqual(split, []);
  assert.equal(tables.length, 3);
  assert.deepEqual(a.V.flat(), []);
  assert.deepEqual(a.msgs, []);
  assert.ok(tables.every((t) => roomOfTable(t, env.p.merge) === 2));
  assert.deepEqual(progress, [1 / 8], 'stops at the first variant without problems');
});

test('a requested room is respected', async () => {
  const { tables, env } = await pack([res(1, 6, { r: 'S' })]);
  assert.equal(roomOfTable(tables[0], env.p.merge), 0);
});

test('a group asked on two tables gets two tables in the same room', async () => {
  const { tables, split, a, env } = await pack([res(1, 20, { tv: 2 })]);
  assert.equal(tables.length, 2);
  assert.deepEqual(split, [], 'two tables were asked: not reported as split');
  assert.equal(new Set(tables.map((t) => roomGroup(roomOfTable(t, env.p.merge), env.p))).size, 1);
  assert.deepEqual(a.V.flat(), []);
});

test('locked tables stay where they are, with their group', async () => {
  const locked = table({ x: 1600, y: 800, k: 2, lock: 1, p: 1 });
  const { tables } = await pack([res(1, 6), res(2, 4)], [locked, table({ x: 400, y: 300, p: 2 })]);
  assert.deepEqual(tables[0], locked);
  assert.equal(tables.filter((t) => t.p === 1).length, 1, 'the locked group is not placed again');
  assert.equal(tables.filter((t) => t.p === 2).length, 1);
});

test('a group bigger than any room is reported missing', async () => {
  const { missing, tables } = await pack([res(1, 400)]);
  assert.deepEqual(missing, [1]);
  assert.equal(tables.length, 0);
});

test('a group asked in a room too small for it is reported missing', async () => {
  const { missing } = await pack([res(1, 60, { r: 'S' })]);
  assert.deepEqual(missing, [1]);
});

test('a big group in Quadrata goes on the horizontal rows, split to fit a row', async () => {
  const { tables, split, env } = await pack([res(1, 50, { r: 'Q' })]);
  const { rowsY } = await import('../../src/layout/rows.js');
  assert.deepEqual(split, [[1, 3]]);
  assert.equal(tables.length, 3);
  assert.ok(tables.every((t) => roomOfTable(t, env.p.merge) === 2 && t.rot === 0 && rowsY(env.p).includes(t.y)));
});

test('a group that takes too long is given up', async () => {
  let t = 0;
  const { missing, tables } = await pack([res(1, 10), res(2, 8)], [], {}, { now: () => (t += 31000) });
  assert.deepEqual(missing, [1, 2]);
  assert.equal(tables.length, 0);
});

test('Saletta alone cannot take 14 + 12 + 10 people: the swaps do not help', async () => {
  const { missing, tables, env } = await pack([res(1, 14, { r: 'S' }), res(2, 12, { r: 'S' }), res(3, 10, { r: 'S' })]);
  assert.deepEqual(missing, [2, 3]);
  assert.equal(tables.length, 1);
  assert.equal(roomOfTable(tables[0], env.p.merge), 0);
});

test('tables that the checks reject are moved or their group is removed', async () => {
  const { missing, tables, a } = await pack([res(1, 6, { r: 'S' }), res(2, 4, { r: 'S' }), res(3, 4, { r: 'S' })], [], {
    party: true,
    fside: 90,
  });
  assert.deepEqual(missing, [2]);
  assert.equal(tables.length, 2);
  assert.deepEqual(a.V.flat(), []);
});
