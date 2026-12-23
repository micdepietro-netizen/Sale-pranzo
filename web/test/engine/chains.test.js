import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildChains, fitsChain, groupOf, joinChain } from '../../src/engine/chains.js';
import { makeEnv } from '../helpers.js';

const SIM = { open: '19:30', reset: 20 };
const { p: P } = makeEnv();

/** A group of `people` arriving at `t` for an hour: the table is free again 80 minutes later. */
const group = (id, t, people, extra = {}) => groupOf({ id, t, p: people, d: 60, ...extra }, SIM);

const chains = (...groups) => buildChains(groups, P);
const ids = (list) => list.map((c) => c.groups.map((g) => g.id));

function freeze(x) {
  Object.values(x).forEach((v) => v && typeof v === 'object' && freeze(v));
  return Object.freeze(x);
}

test('a reservation becomes a group, with what is missing left free', () => {
  assert.deepEqual(groupOf({ id: 7, t: '19:30', p: '4', d: 60 }, SIM), {
    id: 7,
    p: 4,
    room: -1,
    sh: 'A',
    cap: '',
    tv: 1,
    from: 1170,
    to: 1230,
    ready: 1250,
  });
  const asked = group(1, '19:30', 8, { r: 'Q', sh: 'L', cap: 'si', tv: '2' });
  assert.deepEqual([asked.room, asked.sh, asked.cap, asked.tv], [2, 'L', 'si', 2]);
});

test('the number of tables is a whole number from 1 to the people', () => {
  const tv = (value) => group(1, '19:30', 3, { tv: value }).tv;
  assert.deepEqual([0, -2, 'x', 2.7, 9].map(tv), [1, 1, 1, 2, 3]);
});

test('a reservation without a time or without people is not a group', () => {
  assert.equal(group(1, '', 4), null);
  for (const people of [0, -1, '', 'x', undefined, 'Infinity', '1e999']) assert.equal(group(1, '19:30', people), null);
});

test('the table is used again only once it is ready', () => {
  const first = group(1, '19:30', 4);
  assert.deepEqual(ids(chains(first, group(2, '20:50', 4))), [[1, 2]]);
  assert.deepEqual(ids(chains(first, group(2, '20:49', 4))), [[1], [2]]);
});

test('a group enters before, between or after the others where the gaps allow', () => {
  const chain = chains(group(1, '19:30', 4), group(2, '22:00', 4))[0];
  assert.ok(fitsChain(chain, group(3, '20:50', 4, { d: 50 }), P));
  assert.ok(!fitsChain(chain, group(3, '20:50', 4, { d: 55 }), P));
  assert.ok(!fitsChain(chain, group(3, '20:45', 4, { d: 50 }), P));
  assert.ok(fitsChain(chain, group(3, '18:10', 4), P));
  assert.ok(!fitsChain(chain, group(3, '18:11', 4), P));
  assert.ok(fitsChain(chain, group(3, '23:20', 4), P));
  assert.deepEqual(ids([joinChain(chain, group(3, '20:50', 4, { d: 50 }))]), [[1, 3, 2]]);
});

test('a table is at most one module larger than what each of its groups needs', () => {
  // 10 people need 4 modules, 8 need 3, 6 need 2, 2 and 4 need 1.
  assert.deepEqual(ids(chains(group(1, '19:30', 10), group(2, '21:30', 2))), [[1], [2]]);
  assert.deepEqual(ids(chains(group(1, '19:30', 8), group(2, '21:30', 4))), [[1], [2]]);
  assert.deepEqual(ids(chains(group(1, '19:30', 6), group(2, '21:30', 4))), [[1, 2]]);
  // The same when the larger group is the one that joins.
  const [small] = chains(group(1, '19:30', 4));
  assert.ok(fitsChain(small, group(2, '21:30', 6), P));
  assert.ok(!fitsChain(small, group(2, '21:30', 8), P));
});

test('the table is sized on the largest group', () => {
  const [chain] = chains(group(1, '19:30', 5), group(2, '21:30', 6));
  assert.deepEqual([ids([chain]), chain.people], [[[1, 2]], 6]);
});

test('requested rooms must be equal or one of them free', () => {
  const s = group(1, '19:30', 4, { r: 'S' });
  assert.deepEqual(ids(chains(s, group(2, '21:30', 4, { r: 'Q' }))), [[1], [2]]);
  const [chain, ...others] = chains(group(1, '19:30', 4), group(2, '21:30', 4, { r: 'S' }));
  assert.deepEqual([chain.room, others], [0, []]);
  assert.ok(!fitsChain(chain, group(3, '23:30', 4, { r: 'Q' }), P));
  assert.ok(fitsChain(chain, group(3, '23:30', 4, { r: 'S' }), P));
});

test('requested shape and heads must be equal or one of them free', () => {
  for (const [field, one, other] of [
    ['sh', 'I', 'L'],
    ['cap', 'si', 'no'],
  ]) {
    const [chain] = chains(group(1, '19:30', 6), group(2, '21:30', 6, { [field]: one }));
    assert.equal(chain[field], one);
    assert.equal(chain.groups.length, 2);
    assert.ok(!fitsChain(chain, group(3, '23:30', 6, { [field]: other }), P), field);
    assert.ok(fitsChain(chain, group(3, '23:30', 6, { [field]: one }), P), field);
  }
});

test('with the comfortable setting a group with no request is not seated at the heads', () => {
  const settings = makeEnv({ comfort: 'comodo' }).p;
  const free = () => group(1, '19:30', 6);
  const heads = (cap) => group(2, '21:30', 6, { cap });
  assert.equal(buildChains([free(), heads('si')], settings).length, 2);
  assert.equal(buildChains([heads('si'), group(3, '23:30', 6)], settings).length, 2);
  assert.equal(buildChains([free(), heads('no')], settings).length, 1);
  assert.equal(buildChains([free(), group(2, '21:30', 6)], settings).length, 1);
});

test('with any other setting a group with no request takes the heads that another asks for', () => {
  for (const cap of ['si', 'no']) {
    const [chain, ...others] = chains(group(1, '19:30', 6), group(2, '21:30', 6, { cap }));
    assert.deepEqual([chain.cap, others], [cap, []]);
  }
});

test('groups that arrive at the same minute are ordered by when the table is ready, then id', () => {
  const sim = { open: '19:30', reset: 0 };
  const stay = (id, left) => groupOf({ id, t: '19:30', p: 4, d: 60, left }, sim);
  const gone = stay(2, 1170);
  const [chain, ...others] = buildChains([stay(1), gone], P);
  assert.deepEqual([ids([chain]), others], [[[2, 1]], []]);
  // With the same ready time the id decides.
  assert.deepEqual(ids([joinChain(joinChain(chain, stay(4, 1170)), stay(3, 1170))]), [[2, 3, 4, 1]]);
});

test('the wait after a group counts as much as the wait before it', () => {
  const arrivals = ['17:00', '17:05', '21:00', '22:00'];
  const got = chains(...arrivals.map((t, i) => group(i + 1, t, 6)), group(5, '19:30', 4));
  assert.deepEqual(ids(got), [
    [1, 4],
    [2, 5, 3],
  ]);
  // Ten minutes after the first chain, five before the second: the rooms keep them apart.
  const near = chains(group(1, '18:00', 6, { r: 'S' }), group(2, '20:55', 6, { r: 'Q' }), group(3, '19:30', 4));
  assert.deepEqual(ids(near), [[1], [3, 2]]);
});

test('a requested shape sizes the table of those already in the chain', () => {
  const [chain] = chains(group(1, '19:30', 2));
  assert.ok(fitsChain(chain, group(2, '21:30', 2), P));
  assert.ok(!fitsChain(chain, group(2, '21:30', 2, { sh: 'U' }), P));
});

test('the module rule counts all the tables of a group', () => {
  // 8 people on 2 tables take 2 modules, 12 people take 4.
  const [chain] = chains(group(1, '19:30', 8, { tv: 2 }));
  assert.ok(!fitsChain(chain, group(2, '21:30', 12, { tv: 2 }), P));
});

test('a requested shape that needs a larger table is counted', () => {
  // A U takes 4 modules even for 2 people, a free table for 2 takes 1.
  assert.deepEqual(ids(chains(group(1, '19:30', 2, { sh: 'U' }), group(2, '21:30', 2))), [[1], [2]]);
});

test('only groups with the same number of tables share them', () => {
  // One table for 8 takes 3 modules, two tables take 2: the single one is chosen first.
  assert.deepEqual(ids(chains(group(1, '19:30', 8, { tv: 2 }), group(2, '21:30', 8))), [[2], [1]]);
  const [chain, ...others] = chains(group(1, '19:30', 8, { tv: 2 }), group(2, '21:30', 8, { tv: 2 }));
  assert.deepEqual([chain.tv, chain.groups.length, others], [2, 2, []]);
});

test('a group goes to the chain with fewest empty seats', () => {
  // The table for 6 is free later, so it would wait less.
  const got = chains(group(1, '19:30', 5), group(2, '19:40', 6), group(3, '21:30', 4));
  assert.deepEqual(ids(got), [[1, 3], [2]]);
});

test('with the same empty seats a group goes to the chain that waits least', () => {
  const got = chains(group(1, '19:30', 6), group(2, '19:45', 6), group(3, '21:30', 6));
  assert.deepEqual(ids(got), [[1], [2, 3]]);
});

test('larger tables are chosen first', () => {
  const got = chains(group(1, '19:30', 4), group(2, '21:30', 10));
  assert.deepEqual(ids(got), [[2], [1]]);
});

test('the same groups in another order give the same chains, inputs unchanged', () => {
  const groups = freeze(
    Array.from({ length: 24 }, (_, i) =>
      group(i + 1, ['19:30', '20:00', '21:00', '22:30'][i % 4], 2 + (i % 7), { r: i % 5 ? '' : 'R' }),
    ),
  );
  const got = buildChains(groups, P);
  assert.ok(got.length < groups.length);
  assert.deepEqual(buildChains(groups.toReversed(), P), got);
  const chain = freeze(got[0]);
  assert.ok(fitsChain(chain, freeze(group(99, '18:00', chain.people, { d: 15, tv: chain.tv })), P));
  assert.equal(joinChain(chain, group(99, '18:00', 2)).groups.length, chain.groups.length + 1);
});
