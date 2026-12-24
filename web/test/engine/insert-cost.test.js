// What one more reservation may cost: the customer is waiting on the phone.
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { fit, fitGroup } from '../../src/engine/insert.js';
import { Space } from '../../src/engine/space.js';
import { DEFAULT_ZONES } from '../../src/state/defaults.js';
import { makeEnv, table } from '../helpers.js';
import { inputFor, group } from './insert.kit.js';

/** What `run` adds to the Spaces: the Spaces used and the number of additions. */
function inSpaces(run) {
  const used = new Set();
  const original = Space.prototype.add;
  const add = mock.method(Space.prototype, 'add', function (t) {
    used.add(this);
    return original.call(this, t);
  });
  try {
    const out = run();
    return { out, spaces: used.size, adds: add.mock.callCount() };
  } finally {
    add.mock.restore();
  }
}

/** A stock read at every full check of the evening, and the number of reads. */
function counted(stock) {
  const count = { reads: 0 };
  const limits = {
    get stock() {
      return stock(count.reads++);
    },
    maxMoves: 4,
  };
  return { count, limits };
}

/** Ten tables of two modules in the Rettangolare: places are left only where the aisle was reserved. */
function twoRanks(first) {
  const spots = [1062, 1462, 1667, 1872, 2077].map((x) => [x, 150]);
  spots.push(...[1262, 1467, 1672, 1877, 2082].map((x, i) => [x, i ? 365 : 345]));
  const reservations = spots.map((_, i) => group(i + 1, 1, i ? '20:30' : first, { d: 60 }));
  const tables = spots.map(([x, y], i) => table({ x, y, k: 2, h: [0, 0], p: i + 1 }));
  return { reservations, tables };
}

/** The first answer alone: the other times are a second question, with its own cost. */
const first = (tables, reservation, input) => fit(tables, reservation, input, { times: false });

/** fitGroup without the wall, which has its own cost (wall.test.js): what these tests are about. */
function plain(tables, reservation, input) {
  const { tables: found, times } = fit(tables, reservation, input, { ways: 'plain' });
  return { tables: found, times };
}

test('a question costs two Spaces at most: with the reserved aisle and without it', () => {
  // The first table is free in time to be joined, then places without the aisle are tried.
  const { reservations, tables } = twoRanks('19:00');
  const { spaces } = inSpaces(() => first(tables, group(11, 6, '20:30', { r: 'R' }), inputFor(reservations)));
  assert.equal(spaces, 2);
});

test('without the reserved aisle only the places refused from the same end are hidden', () => {
  const { reservations, tables } = twoRanks('20:30');
  const { add, find } = Space.prototype;
  // The scan order that each table hidden from a scan was added for.
  const hidden = new Map();
  let reserved = null;
  let last = 0;
  const mixed = [];
  const adds = mock.method(Space.prototype, 'add', function (t) {
    reserved ??= this;
    if (this !== reserved && !tables.includes(t) && !hidden.has(t)) hidden.set(t, last);
    return add.call(this, t);
  });
  const finds = mock.method(Space.prototype, 'find', function (spec, r, order, counter) {
    if (this !== reserved) {
      mixed.push(...this.placed.filter((x) => hidden.has(x.table) && hidden.get(x.table) !== order));
      last = order;
    }
    return find.call(this, spec, r, order, counter);
  });
  try {
    fitGroup(tables, group(11, 6, '20:30', { r: 'R' }), inputFor(reservations));
  } finally {
    adds.mock.restore();
    finds.mock.restore();
  }
  assert.ok(new Set(hidden.values()).size > 1);
  assert.deepEqual(mixed, []);
});

test('joining tables is not tried again when the call would be the same', () => {
  // Six tables apart, ready one after the other, and a seventh held until late:
  // nothing can be joined, and every call puts aside the one still held.
  const spots = [150, 500, 850].flatMap((x) => [150, 450].map((y) => [x, y]));
  const reservations = spots.map((_, i) => group(i + 1, 4, `19:${30 + i * 5}`, { d: 60, r: 'S' }));
  reservations.push(group(8, 4, '23:30', { d: 60, r: 'S' }));
  const tables = [...spots, [500, 300]].map(([x, y], i) => table({ x, y, p: reservations[i].id }));
  const input = inputFor(reservations, { limits: { stock: 7, maxMoves: 4 } });
  const asked = group(7, 6, '22:00', { d: 30, r: 'S' });
  const { adds } = inSpaces(() => first(tables, asked, input));
  assert.ok(adds < 30, `${adds} additions`);
});

test('a time is not skipped for one that had more tables ready', () => {
  // Joining stops after a number of places: with more tables ready it can miss what
  // it finds with fewer. Here nothing is found at 22:40, two earlier times work.
  const reservations = [group(8, 10, '21:20', { d: 60 }), group(13, 9, '20:20', { d: 85 })];
  const tables = [
    table({ x: 1532, y: 1400, k: 4, h: [1, 1], p: 8, s: 1280 }),
    table({ x: 1987, y: 1185, k: 4, h: [1, 0], p: 13 }),
    table({ x: 1942, y: 1400, sh: 'L', k: 1, a: 3, h: [1, 0], rot: 1, s: 1330 }),
  ];
  const input = inputFor(reservations, { limits: { stock: 12, maxMoves: 4 } });
  const asked = group(1000, 4, '22:40', { d: 90, cap: 'no' });
  assert.deepEqual(plain(tables, asked, input), { tables: null, times: ['22:35', '22:30'] });
});

test('joined tables that the checks refuse are not taken for a call that found nothing', () => {
  // Two single tables that only joined seat six, both ready at 20:50.
  const reservations = [1, 2].map((id) => group(id, 4, '19:30', { d: 60, r: 'S' }));
  const tables = [150, 365].map((x, i) => table({ x, y: 150, p: i + 1 }));
  // The stock is read for the new tables, then by each check: the first list is refused.
  const { limits } = counted((n) => (n >= 1 && n <= 3 ? 0 : 2));
  const input = inputFor(reservations, { env: makeEnv({}, reservations), limits });
  const out = fitGroup(tables, group(3, 6, '21:00', { d: 60, r: 'S' }), input);
  assert.deepEqual(out, { tables: null, times: ['21:05', '20:55'] });
});

test('new tables are not refused for an aisle warning the evening already has', () => {
  // Wider than the entrances: the warning is there with any table.
  const env = makeEnv({ zones: DEFAULT_ZONES, main: 150 });
  assert.ok(fitGroup([], group(1, 2, '20:30'), inputFor([], { env })).tables);
});

test('new tables that cut an aisle are refused before the evening is checked in full', () => {
  const { reservations, tables } = twoRanks('20:30');
  const { count, limits } = counted(() => null);
  const out = plain(tables, group(11, 6, '20:30', { r: 'R' }), inputFor(reservations, { limits }));
  assert.equal(out.tables, null);
  // The stock is read for the new tables only: no full check at all.
  assert.equal(count.reads, 1);
});

test('a time that sees other changes of the tables is not taken for a call that found nothing', () => {
  // The evening of the later slide in reshape.test.js: at 22:30 joining finds
  // nothing, at 22:45 it does, ready at the same minute but with fewer changes ahead.
  const booked = [
    [4, '19:30'],
    [4, '19:30'],
    [6, '22:30'],
    [4, '22:00', 120],
    [4, '22:40'],
  ].map(([p, t, d = 60], i) => group(i + 1, p, t, { d, r: 'S' }));
  const side = { rot: 1, h: [0, 0], lock: true };
  const tables = [
    table({ x: 500, y: 350, p: 1 }),
    table({ x: 700, y: 350, p: 2 }),
    ...[40, 120].map((y) => table({ x: 500, y, h: [0, 0], p: 4, lock: true })),
    table({ x: 400, y: 150, ...side, e: 1360 }),
    table({ x: 600, y: 150, ...side, p: 5, s: 1360 }),
  ];
  const input = inputFor(booked, { env: makeEnv({}, booked), limits: { stock: 5, maxMoves: null } });
  assert.deepEqual(fitGroup(tables, booked[2], input), { tables: null, times: ['22:45', '22:50'] });
});

test('the checks a question costs have a ceiling, also for new tables', () => {
  const readsFor = (tables, r, stock) => {
    const { count, limits } = counted(stock);
    const input = inputFor([], { limits });
    assert.equal(fit(tables, r, input, { ways: 'plain', times: false }).tables, null);
    return count.reads;
  };
  // Forty free tables and a stock that changes at every read: every list is refused.
  const forty = Array.from({ length: 40 }, (_, i) =>
    table({ x: 1500 + (i % 8) * 100, y: 700 + Math.floor(i / 8) * 150 }),
  );
  const reads = readsFor(forty, group(1, 2, '21:00'), (n) => -n);
  // Three reads for each of 30 lists and the evening without the group, one for the new tables.
  assert.ok(reads <= 3 * 31 + 1, `${reads} reads`);
  // On an empty floor there are places everywhere and every one is refused: the
  // first read of the stock sizes the new tables, the later ones find none. Three
  // reads for each refused list, two for the evening without the group.
  const checksFor = (r) => (readsFor([], r, (n) => (n ? 0 : null)) - 3) / 3;
  // 8 with the aisles free and 12 without the reserved one.
  const couple = checksFor(group(1, 2, '20:30'));
  assert.ok(couple > 12 && couple <= 20, `${couple} checks`);
  // Two tables: only with the aisles free, and there are more than 8 ways.
  assert.equal(checksFor(group(1, 8, '20:30', { tv: 2 })), 8);
  // Here the marker's chairs do not fit and hide nothing: without its smaller
  // second mark the same place would come back without end.
  const four = checksFor(group(1, 4, '20:30', { r: 'R' }));
  assert.ok(four > 8 && four <= 20, `${four} checks`);
});
