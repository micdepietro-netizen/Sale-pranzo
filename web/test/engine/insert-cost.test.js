// What one more reservation may cost: the customer is waiting on the phone.
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { fitGroup } from '../../src/engine/insert.js';
import { Space } from '../../src/engine/space.js';
import { table } from '../helpers.js';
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

test('a question costs two Spaces at most: with the reserved aisle and without it', () => {
  // The first table is free in time to be joined, then places without the aisle are tried.
  const { reservations, tables } = twoRanks('19:00');
  const { spaces } = inSpaces(() => fitGroup(tables, group(11, 6, '20:30', { r: 'R' }), inputFor(reservations)));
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

test('joining tables is not tried again when no table has become ready in between', () => {
  // Six tables apart, each held until a different time: nothing can be joined.
  const spots = [150, 500, 850].flatMap((x) => [150, 450].map((y) => [x, y]));
  const reservations = spots.map((_, i) => group(i + 1, 4, `19:${30 + i * 5}`, { d: 60, r: 'S' }));
  const tables = spots.map(([x, y], i) => table({ x, y, p: i + 1 }));
  const input = inputFor(reservations, { limits: { stock: 6, maxMoves: 4 } });
  const asked = group(7, 6, '21:10', { d: 60, r: 'S' });
  const { adds } = inSpaces(() => fitGroup(tables, asked, input));
  // Six for the new tables; a call at every time tried would add ten more.
  assert.ok(adds < 12, `${adds} additions`);
});

test('new tables that cut an aisle are refused before the evening is checked in full', () => {
  const { reservations, tables } = twoRanks('20:30');
  const { count, limits } = counted(() => null);
  const out = fitGroup(tables, group(11, 6, '20:30', { r: 'R' }), inputFor(reservations, { limits }));
  assert.equal(out.tables, null);
  // The stock is read for the new tables only: no full check at all.
  assert.equal(count.reads, 1);
});

test('the checks of the evening in full have a ceiling for each question', () => {
  // Forty free tables and a stock that changes at every read: every list is refused.
  const tables = Array.from({ length: 40 }, (_, i) =>
    table({ x: 1500 + (i % 8) * 100, y: 700 + Math.floor(i / 8) * 150 }),
  );
  const { count, limits } = counted((n) => -n);
  assert.equal(fitGroup(tables, group(1, 2, '21:00'), inputFor([], { limits })).tables, null);
  // Three reads for each of 30 lists and the evening without the group, one for the new tables.
  assert.ok(count.reads <= 3 * 31 + 1, `${count.reads} reads`);
});
