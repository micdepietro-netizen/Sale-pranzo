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

test('two columns, balanced by height, never splitting a time', () => {
  const of = (...sizes) => sizes.map((n, i) => ({ time: String(i), list: Array(n).fill(0) }));
  const sizes = (cols) => cols.map((c) => c.map((g) => g.list.length));
  assert.deepEqual(sizes(columnsOf(of(3, 5, 5, 4, 5, 8))), [
    [3, 5, 5],
    [4, 5, 8],
  ]);
  assert.deepEqual(sizes(columnsOf(of(4))), [[4], []]);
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
