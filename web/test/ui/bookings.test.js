import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as actions from '../../src/ui/actions/bookings.js';
import { ctx as app } from '../../src/ui/context.js';

const { bookingState, columnsOf, groupByTime } = actions;

const res = (id, o) => ({ id, n: 'N' + id, t: '20:30', p: 2, d: 120, r: '', sh: 'A', ...o });
const ctx = (o) => ({
  S: { tables: [] },
  A: { g: [] },
  SIM: { open: 1155, out: [] },
  unplaced: [],
  ...o,
});
const seated = (s, e) => ({ s, e, table: 'Q1', room: 2 });

test('times are sorted, each with its groups in list order and their people', () => {
  const list = [res(1, { t: '21:00', p: 5 }), res(2, { t: '19:15', p: 3 }), res(3, { t: '21:00', p: '4' })];
  assert.deepEqual(
    groupByTime(list).map((g) => [g.time, g.list.map((r) => r.id), g.people]),
    [
      ['19:15', [2], 3],
      ['21:00', [1, 3], 9],
    ],
  );
});

test('a group with tables is marked with the first one, and says how many more', () => {
  const state = ctx({
    S: { tables: [{ p: null }, { p: 7 }, { p: 7 }] },
    A: {
      g: [
        { id: 'S1', r: 0 },
        { id: 'Q4', r: 2 },
        { id: 'R2', r: 1 },
      ],
    },
    SIM: { open: 1155, out: [seated(1230, 1350)] },
  });
  assert.deepEqual(bookingState(res(7), 0, state), { mark: 'Q4 +1', room: 2, state: 'table', note: 'fino alle 22:30' });
  state.S.tables[2].p = null;
  assert.equal(bookingState(res(7), 0, state).mark, 'Q4');
});

test('lost only when the arrangement or the simulation found no place', () => {
  const none = bookingState(res(1), 0, ctx({ SIM: { open: 1155, out: [seated(1230, 1350)] } }));
  assert.deepEqual(none, { mark: '', room: -1, state: 'none', note: 'fino alle 22:30' });
  assert.equal(bookingState(res(1), 0, ctx({ unplaced: [2] })).state, 'none');
  assert.deepEqual(bookingState(res(1), 0, ctx({ unplaced: [1] })), {
    mark: '!',
    room: -1,
    state: 'lost',
    note: 'senza tavolo',
  });
  const lost = ctx({ S: { tables: [{ p: 1 }] }, A: { g: [{ id: 'Q1', r: 2 }] } });
  lost.SIM.out = [{ lost: 'attesa oltre 20 min' }];
  assert.deepEqual(bookingState(res(1), 0, lost), {
    mark: '!',
    room: -1,
    state: 'lost',
    note: 'senza tavolo, attesa oltre 20 min',
  });
});

test('the second line tells a late seating, the end past midnight and what was asked for', () => {
  const late = ctx({ SIM: { open: 1155, out: [seated(1300, 1455)] } });
  assert.equal(bookingState(res(1, { t: '21:30' }), 0, late).note, 'al tavolo alle 21:40, fino alle 00:15');
  // Arriving before the opening is not a late seating.
  const early = ctx({ SIM: { open: 1155, out: [seated(1155, 1275)] } });
  assert.equal(bookingState(res(1, { t: '19:00' }), 0, early).note, 'fino alle 21:15');
  const asked = res(1, { r: 'S', sh: 'L', tv: 2 });
  assert.equal(bookingState(asked, 0, ctx()).note, 'fino alle 22:30, Saletta, a L, su 2 tavoli');
});

test('two columns, balanced by height', () => {
  const of = (...sizes) => sizes.map((n, i) => ({ time: String(i), list: Array(n).fill(0) }));
  const sizes = (cols) => cols.map((c) => c.map((g) => g.list.length));
  assert.deepEqual(sizes(columnsOf(of(5, 3, 4, 4))), [
    [5, 3],
    [4, 4],
  ]);
  assert.deepEqual(sizes(columnsOf(of(3))), [[3], []]);
});

test('with no tables a group never arranged is not marked as lost', () => {
  const none = ctx({ SIM: { open: 1155, out: [{ lost: 'attesa oltre 20 min' }] } });
  assert.deepEqual(bookingState(res(1), 0, none), { mark: '', room: -1, state: 'none', note: 'fino alle 22:30' });
});

test('arrivals after midnight, until 05:59, come after the evening ones', () => {
  const list = ['00:00', '23:30', '06:00', '05:59', '20:00'].map((t, i) => res(i, { t }));
  assert.deepEqual(
    groupByTime(list).map((g) => g.time),
    ['06:00', '20:00', '23:30', '00:00', '05:59'],
  );
});

/** The app's state without a page: what refresh does is only counted. */
function fake(list) {
  const calls = { refresh: 0 };
  app.S = { res: list, tables: [], nid: 1, gen: {} };
  app.refresh = () => calls.refresh++;
  return calls;
}

test('the random example has from 1 to 200 groups', () => {
  for (const [asked, made] of [
    [100000, 200],
    ['-3', 1],
    ['', 1],
    [12, 12],
  ]) {
    fake([]);
    actions.example({ n: asked, mode: 'turni', m: [100, 0, 0, 0], seed: 1 });
    assert.deepEqual([app.S.gen.n, app.S.res.length], [made, made], String(asked));
  }
});

test('a held button writes at once, and calculates again at most four times a second', () => {
  const calls = fake([res(1)]);
  for (let p = 3; p <= 8; p++) actions.setCount(1, 'p', p);
  assert.equal(app.S.res[0].p, 8);
  assert.equal(calls.refresh, 1);
  actions.flushCount();
  assert.equal(calls.refresh, 2);
  actions.flushCount();
  assert.equal(calls.refresh, 2);
});

const times = (...sizes) =>
  sizes.map((n, i) => ({ time: String(i), list: Array.from({ length: n }, (_, j) => j), people: n }));
const cut = (cols) => cols.map((c) => c.map((g) => [g.time, g.list.length, ...(g.continued ? ['segue'] : [])]));

test('a time goes on in the second column when the balance falls inside it', () => {
  const [left, right] = columnsOf(times(17), 10);
  assert.deepEqual(cut([left, right]), [[['0', 9]], [['0', 8, 'segue']]]);
  // The first heading keeps the totals of the whole time.
  assert.deepEqual([left[0].total, left[0].people], [17, 17]);
  assert.deepEqual([...left[0].list, ...right[0].list], times(17)[0].list);
  assert.deepEqual(cut(columnsOf(times(2, 12, 2), 30)), [
    [
      ['0', 2],
      ['1', 6],
    ],
    [
      ['1', 6, 'segue'],
      ['2', 2],
    ],
  ]);
});

test('never fewer than 2 rows of a time on a side of the split', () => {
  // The balance falls after the first row of the second time: the break goes to its edge.
  assert.deepEqual(cut(columnsOf(times(6, 3, 3), 5)), [
    [['0', 6]],
    [
      ['1', 3],
      ['2', 3],
    ],
  ]);
  for (let n = 1; n < 12; n++) {
    for (const column of columnsOf(times(3, n, 2), 1)) {
      for (const g of column) assert.ok(g.list.length >= Math.min(2, n), `${n}: ${g.list.length}`);
    }
  }
});

test('one time that fits the height of a column stays in one column', () => {
  assert.deepEqual(cut(columnsOf(times(8), 10)), [[['0', 8]], []]);
  assert.deepEqual(cut(columnsOf(times(8), 8)), [[['0', 4]], [['0', 4, 'segue']]]);
  assert.deepEqual(cut(columnsOf(times(3), 1)), [[['0', 3]], []]);
});

test('a time that cannot be read comes last and leaves the others in order', () => {
  const list = ['21:00', '25:00', '00:30', '19:00', 'boh', '20:00'].map((t, i) => res(i, { t }));
  assert.deepEqual(
    groupByTime(list).map((g) => g.time),
    ['19:00', '20:00', '21:00', '00:30', '25:00', 'boh'],
  );
});

test('a count is saved at once, the calculation may wait', (t) => {
  const saved = [];
  globalThis.localStorage = { setItem: (key, value) => saved.push(JSON.parse(value).res[0].p) };
  t.after(() => delete globalThis.localStorage);
  actions.flushCount();
  const calls = fake([res(1)]);
  app.S.sim = {};
  actions.setCount(1, 'p', 3);
  actions.setCount(1, 'p', 4);
  assert.equal(saved.at(-1), 4);
  assert.ok(calls.refresh <= 1);
  actions.flushCount();
});

test('after midnight is still the same evening, on time and after the others', () => {
  const night = ctx({ SIM: { open: 1155, out: [seated(1470, 1590)] } });
  assert.equal(bookingState(res(1, { t: '00:30' }), 0, night).note, 'fino alle 02:30');
  const waiting = ctx({ SIM: { open: 1155, out: [seated(1480, 1600)] } });
  assert.equal(bookingState(res(1, { t: '00:30' }), 0, waiting).note, 'al tavolo alle 00:40, fino alle 02:40');
  const list = [res(1, { t: '00:30' }), res(2, { t: '23:00' })];
  assert.deepEqual(
    groupByTime(list, 1155).map((g) => g.time),
    ['23:00', '00:30'],
  );
  // With an opening before six, the small hours come first.
  assert.deepEqual(
    groupByTime(list, 300).map((g) => g.time),
    ['00:30', '23:00'],
  );
});
