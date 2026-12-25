// Changes kept while the server did not answer, checked against what it has now.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanTable } from '../../src/state/entries.js';
import { applyOps, emptyDoc } from '../../src/sync/doc.js';
import { reconcile } from '../../src/sync/merge.js';
import { revert } from '../../src/ui/live/undo.js';

const table = (more = {}) => ({ id: 'a', x: 0, y: 0, k: 1, p: null, ...more });
const group = (more = {}) => ({ id: 1, n: 'Rossi', p: 4, t: '20:00', ...more });
const doc = (more = {}) => ({ ...emptyDoc(), ...more });
const t = (w, v, s) => ({ k: 't', id: 'a', w, v, ...(s && { s }) });
const on = (value) => doc({ t: value ? { a: value } : {} });
const sent = (r) => r.ops.map((o) => o.v);
const refused = (r) => r.conflicts.map((c) => [c.k, c.id, c.gone]);

for (const [name, server, ops, values, conflicts] of [
  ['unchanged there: sent', table(), [t(table(), table({ x: 25 }))], [table({ x: 25 })], []],
  [
    'another field changed there: merged',
    table({ k: 3 }),
    [t(table(), table({ x: 25 }))],
    [table({ x: 25, k: 3 })],
    [],
  ],
  ['already so there: nothing', table({ x: 25 }), [t(table(), table({ x: 25 }))], [], []],
  ['same field changed there: refused', table({ x: 50 }), [t(table(), table({ x: 25 }))], [], [['t', 'a', false]]],
  ['x and y go together', table({ y: 50 }), [t(table(), table({ x: 25 }))], [], [['t', 'a', false]]],
  ['deleted there: refused', null, [t(table(), table({ x: 25 }))], [], [['t', 'a', true]]],
  ['deleted here and there: nothing', null, [t(table(), null)], [], []],
  ['deleted here, unchanged there: sent', table(), [t(table(), null)], [null], []],
  ['deleted here, changed there: refused', table({ k: 2 }), [t(table(), null)], [], [['t', 'a', false]]],
  ['added here: sent', null, [t(null, table())], [table()], []],
  ['added and removed here: nothing', null, [t(null, table()), t(table(), null)], [], []],
  [
    'two changes in a row count from the first one',
    table(),
    [t(table(), table({ x: 25 })), t(table({ x: 25 }), table({ x: 50 }))],
    [table({ x: 50 })],
    [],
  ],
  [
    'a value of a request whose answer was lost is mine, not theirs',
    table({ x: 25 }),
    [t(table(), table({ x: 25 }), 1), t(table({ x: 25 }), table({ x: 50 }))],
    [table({ x: 50 })],
    [],
  ],
  [
    'the same value never sent is theirs',
    table({ x: 25 }),
    [t(table(), table({ x: 25 })), t(table({ x: 25 }), table({ x: 50 }))],
    [],
    [['t', 'a', false]],
  ],
  [
    'moved and moved back after a lost answer: sent back',
    table({ x: 25 }),
    [t(table(), table({ x: 25 }), 1), t(table({ x: 25 }), table())],
    [table()],
    [],
  ],
  ['deleted and brought back here, unchanged there: nothing', table(), [t(table(), null), t(null, table())], [], []],
]) {
  test(`a table ${name}`, () => {
    const r = reconcile(on(server), ops);
    assert.deepEqual(sent(r), values);
    assert.deepEqual(refused(r), conflicts);
  });
}

test('what is sent carries the value it was checked against', () => {
  const r = reconcile(on(table({ k: 3 })), [t(table(), table({ x: 25 }))]);
  assert.deepEqual(r.ops[0].w, table({ k: 3 }));
});

test('a group: merged by field, refused on the same field or when deleted', () => {
  const change = { k: 'r', id: '1', w: group(), v: group({ p: 6 }) };
  const there = (value) => doc({ r: value ? { 1: value } : {}, ro: value ? ['1'] : [] });
  assert.deepEqual(sent(reconcile(there(group({ t: '21:00' })), [change])), [group({ p: 6, t: '21:00' })]);
  assert.deepEqual(refused(reconcile(there(group({ p: 5 })), [change])), [['r', '1', false]]);
  assert.deepEqual(refused(reconcile(there(null), [change])), [['r', '1', true]]);
});

test('a table is not given to a group deleted there', () => {
  const r = reconcile(on(table()), [t(table(), table({ p: 1, pp: 4 }))]);
  assert.deepEqual(r.ops, []);
  assert.deepEqual(refused(r), [['r', '1', true]]);
});

test('a group whose deletion is refused keeps its tables', () => {
  const server = doc({ t: { a: table({ p: 1, pp: 4 }) }, r: { 1: group({ p: 8 }) }, ro: ['1'] });
  const r = reconcile(server, [
    { k: 'r', id: '1', w: group(), v: null },
    t(table({ p: 1, pp: 4 }), table({ p: null })),
  ]);
  assert.deepEqual(r.ops, []);
  assert.deepEqual(refused(r), [['r', '1', false]]);
});

test('zones: what was added and removed here, on top of theirs', () => {
  const [one, two, three] = [
    [0, 0, 50, 50],
    [100, 0, 50, 50],
    [200, 0, 50, 50],
  ];
  const r = reconcile(doc({ z: [one, two] }), [{ k: 'z', w: [one], v: [three] }]);
  assert.deepEqual(sent(r), [[two, three]]);
  assert.deepEqual(reconcile(doc({ z: [two] }), [{ k: 'z', w: [one, two], v: [two] }]).ops, []);
});

test('settings one by one: the others keep theirs', () => {
  const m = (more) => ({ doors: true, party: false, merge: false, ...more });
  const r = reconcile(doc({ m: m({ merge: true }) }), [{ k: 'm', id: 'party', w: false, v: true }]);
  assert.deepEqual(sent(r), [true]);
  assert.equal(applyOps(doc({ m: m({ merge: true }) }), r.ops).m.merge, true);
});

test('the order of the list', () => {
  const ids = (list) => Object.fromEntries(list.map((id) => [id, group({ id: +id })]));
  const server = (ro) => doc({ r: ids(ro), ro });
  const reorder = { k: 'ro', w: ['1', '2', '3'], v: ['3', '1', '2'] };
  assert.deepEqual(sent(reconcile(server(['1', '2', '3']), [reorder])), [['3', '1', '2']]);
  assert.deepEqual(sent(reconcile(server(['1', '2', '3', '4']), [reorder])), [['3', '4', '1', '2']]);
  assert.deepEqual(reconcile(server(['3', '1', '2']), [reorder]).ops, []);
  const refusedOrder = reconcile(server(['2', '1', '3']), [reorder]);
  assert.deepEqual(refusedOrder.ops, []);
  assert.deepEqual(refused(refusedOrder), [['ro', undefined, false]]);
  // A group added at the top here goes to the top there too, whatever their order.
  const added = reconcile(server(['2', '1', '3']), [
    { k: 'r', id: '9', w: null, v: group({ id: 9 }) },
    { k: 'ro', w: ['1', '2', '3'], v: ['9', '1', '2', '3'] },
  ]);
  assert.deepEqual(added.ops.at(-1).v, ['9', '2', '1', '3']);
  assert.deepEqual(added.conflicts, []);
});

test('a table added here and seated in a group deleted there is added, free, and both are told', () => {
  const added = table({ p: 1, pp: 2 });
  const r = reconcile(doc(), [t(null, added)]);
  assert.deepEqual(sent(r), [table()]);
  assert.deepEqual(
    r.conflicts.map((c) => [c.k, c.id, !!c.freed]),
    [
      ['r', '1', false],
      ['t', 'a', true],
    ],
  );
});

test('a change merged with the one taking it back still counts against theirs', () => {
  const there = table({ p: 7, pp: 9 });
  const r = reconcile(doc({ t: { a: there }, r: { 7: group({ id: 7 }) }, ro: ['7'] }), [
    { k: 't', id: 'a', w: table(), v: table(), c: ['p,pp'] },
  ]);
  assert.deepEqual([r.ops, refused(r)], [[], [['t', 'a', false]]]);
});

test('a group added here that the server already has stays where it was moved', () => {
  const r = reconcile(doc({ r: { 1: group(), 2: group({ id: 2 }), 3: group({ id: 3 }) }, ro: ['1', '3', '2'] }), [
    { k: 'ro', w: ['1', '2'], v: ['1', '2', '3'], s: true },
  ]);
  assert.deepEqual(r.ops, []);
});

test('a group added and one deleted with a new order: the added one is listed once', () => {
  const [one, three] = [group(), group({ id: 3 })];
  const theirs = doc({ r: { 1: one, 2: group({ id: 2 }) }, ro: ['1', '2'] });
  const r = reconcile(theirs, [
    { k: 'r', id: '1', w: one, v: null },
    { k: 'r', id: '3', w: null, v: three },
    { k: 'ro', w: ['2', '3'], v: ['3', '2'] },
  ]);
  assert.deepEqual(applyOps(theirs, r.ops).ro, ['3', '2']);
});

test('a zone added in one tab and removed in another is removed, in whatever order they are gathered', () => {
  const zone = [1, 0, 10, 10];
  const r = reconcile(doc({ z: [zone] }), [
    { k: 'z', w: [zone], v: [] },
    { k: 'z', w: [], v: [zone], s: true },
  ]);
  assert.deepEqual(sent(r), [[]]);
});

test('an order made on one still waiting from another tab counts as the later one', () => {
  const theirs = doc({ r: { 1: group(), 2: group({ id: 2 }) }, ro: ['2', '1'] });
  // Gathered from two tabs, the reorder that had left comes second.
  const r = reconcile(theirs, [
    { k: 'ro', w: ['2', '1'], v: ['1', '2'] },
    { k: 'ro', w: ['1', '2'], v: ['2', '1'], s: true },
  ]);
  assert.deepEqual([applyOps(theirs, r.ops).ro, r.conflicts], [['1', '2'], []]);
});

test('a group that the order of the server does not list can still be moved', () => {
  // Someone reordered without knowing of group 3: it is shown last all the same.
  const theirs = doc({ r: { 1: group(), 2: group({ id: 2 }), 3: group({ id: 3 }) }, ro: ['2', '1'] });
  const r = reconcile(theirs, [
    { k: 'ro', w: ['1', '2'], v: ['2', '1'], s: true },
    { k: 'ro', w: ['2', '1', '3'], v: ['1', '3', '2'] },
  ]);
  assert.deepEqual(applyOps(theirs, r.ops).ro, ['1', '3', '2']);
});

test('a table added and moved in one tab, moved in another from where it was added: said', () => {
  const r = reconcile(doc(), [t(null, table({ x: 25 })), t(table(), table({ x: 50 }))]);
  assert.deepEqual([sent(r), refused(r)], [[table({ x: 25 })], [['t', 'a', true]]]);
});

test('a table added and removed again, kept as one change: nothing', () => {
  const r = reconcile(doc(), [t(null, null)]);
  assert.deepEqual([r.ops, r.conflicts], [[], []]);
});

test('seats chosen offline and another group given meanwhile do not add up to tight seats', () => {
  const was = table({ p: 1 });
  const chosen = { ...was, manual: 1, sides: [9, 9, 0, 0], of: 1 };
  const given = table({ p: 2 });
  for (const [there, mine] of [
    [given, chosen],
    [chosen, given],
  ]) {
    const server = doc({ t: { a: there }, r: { 1: group(), 2: group({ id: 2 }) } });
    const out = applyOps(server, reconcile(server, [t(was, mine)]).ops).t.a;
    const seen = cleanTable(structuredClone(out));
    assert.deepEqual([seen.p, seen.manual, seen.sides], [2, undefined, undefined]);
  }
  // Two choices of seats at once are one field: refused, not mixed.
  const other = { ...was, manual: 1, sides: [8, 8, 0, 0], of: 1 };
  assert.deepEqual(refused(reconcile(doc({ t: { a: other }, r: { 1: group() } }), [t(was, chosen)])), [
    ['t', 'a', false],
  ]);
});

test('undo of a step never leaves seats that no longer fit the table', () => {
  const line = { ...table(), sh: 'I', k: 3, a: 0, p: null };
  const l = { ...line, sh: 'L', a: 2, manual: 1, sides: [1, 1, 1, 1, 1, 1], of: null };
  // Another device chose seats on the line since.
  const now = { ...line, manual: 1, sides: [4, 4, 0, 0], of: null };
  const [back] = revert([now], [{ id: 'a', before: l, after: line }]);
  assert.equal(back.sh, 'L');
  assert.equal(back.sides, undefined);
});
