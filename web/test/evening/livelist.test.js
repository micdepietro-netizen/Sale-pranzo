import assert from 'node:assert/strict';
import { test } from 'node:test';
import { liveList, mayArrive } from '../../src/evening/livelist.js';

const sim = { open: '19:30' };
const group = (id, t) => ({ id, n: 'G' + id, t, d: 90, p: 2 });
const names = (list) => Object.fromEntries(Object.entries(list).map(([part, all]) => [part, all.map((r) => r.id)]));

test('the groups of Live, each part in its order', () => {
  const res = [
    group(1, '20:00'),
    group(2, '19:30'),
    group(3, '22:00'),
    group(4, '21:00'),
    group(5, '20:00'),
    group(6, '19:30'),
    group(7, '20:30'),
    group(8, '20:30'),
    group(9, '19:30'),
    group(10, '19:30'),
    group(11, '00:30'),
    group(12, ''),
  ];
  const row = (state, more) => ({ state, ...more });
  const states = new Map([
    [1, row('late', { until: 1290 })],
    [2, row('late', { until: 1245 })],
    [3, row('booked', {})],
    [4, row('expected', {})],
    [5, row('seated', { until: 1320 })],
    [6, row('seated', { until: 1275 })],
    [7, row('gone', { at: 1250 })],
    [8, row('gone', { at: 1265 })],
    [9, row('none', {})],
    [10, row('booked', {})],
    [11, row('booked', {})],
    [12, row('none', {})],
  ]);
  assert.deepEqual(names(liveList(res, states, sim)), {
    late: [2, 1],
    // By arrival, after midnight too; what cannot be read last.
    due: [9, 10, 4, 3, 11, 12],
    seated: [6, 5],
    gone: [8, 7],
  });
});

test('without a present minute everybody is to arrive, by time', () => {
  const res = [group(1, '21:00'), { ...group(2, '19:30'), arr: 1170 }, { ...group(3, '20:00'), left: 1250 }];
  assert.deepEqual(names(liveList(res, null, sim)), { late: [], due: [2, 3, 1], seated: [], gone: [] });
});

test('"Arrivato" from one hour before, not earlier', () => {
  // 21:10, on the scale of the evening.
  const now = 1270;
  assert.equal(mayArrive(group(1, '22:10'), now, sim), true);
  assert.equal(mayArrive(group(1, '22:11'), now, sim), false);
  assert.equal(mayArrive(group(1, '19:30'), now, sim), true);
  assert.equal(mayArrive(group(1, ''), now, sim), true);
});
