import assert from 'node:assert/strict';
import { test } from 'node:test';
import { interval, moments, standsAt } from '../../src/evening/timeline.js';
import { table } from '../helpers.js';

const SIM = { open: '19:30', reset: 20 };

test('a table is ready again 20 minutes after the estimated end', () => {
  assert.deepEqual(interval({ t: '19:30', d: 120, p: 4 }, SIM), { from: 1170, to: 1290, ready: 1310 });
});

test('actual arrival and departure win over the estimate', () => {
  assert.deepEqual(interval({ t: '19:30', d: 120, arr: 1180, left: 1250 }, SIM), {
    from: 1180,
    to: 1250,
    ready: 1270,
  });
  assert.deepEqual(interval({ t: '19:30', d: 120, arr: 1180 }, SIM), { from: 1180, to: 1300, ready: 1320 });
});

test('times before 06:00 belong to the end of an evening that opens later', () => {
  assert.equal(interval({ t: '00:15', d: 60 }, SIM).from, 1455);
  assert.equal(interval({ t: '00:15', d: 60 }, { ...SIM, open: '06:00' }).from, 1455);
  assert.equal(interval({ t: '05:00', d: 60 }, { ...SIM, open: '00:00' }).from, 300);
});

test('actual times are already on the scale of the evening', () => {
  assert.deepEqual(interval({ t: '00:15', d: 60, arr: 100, left: 200 }, SIM), { from: 100, to: 200, ready: 220 });
});

test('no time or no duration', () => {
  assert.equal(interval({ t: '', d: 120 }, SIM), null);
  assert.equal(interval({ t: 'abc', d: 120 }, SIM), null);
  assert.equal(interval({ d: 120 }, SIM), null);
  assert.equal(interval({ t: '20:00' }, SIM).to, 1290); // 90 minutes when missing, as in sim/evening.js
  assert.equal(interval({ t: '20:00', d: 0 }, SIM).to, 1290);
  assert.equal(interval({ t: '20:00', d: 5 }, SIM).to, 1215); // never shorter than 15 minutes
});

test('a table stands from its setup until just before it is taken apart', () => {
  const t = table({ s: 1200, e: 1300 });
  assert.deepEqual(
    [1199, 1200, 1299, 1300].map((at) => standsAt(t, at)),
    [false, true, true, false],
  );
  assert.equal(standsAt(table({}), -Infinity), true);
});

test('moments split where a table is set up or taken apart', () => {
  const ts = [table({}), table({ e: 1310 }), table({ s: 1310 })];
  assert.deepEqual(moments(ts), [
    { from: -Infinity, to: 1310, idx: [0, 1] },
    { from: 1310, to: Infinity, idx: [0, 2] },
  ]);
  assert.deepEqual(moments([]), [{ from: -Infinity, to: Infinity, idx: [] }]);
});

test('adjacent spans with the same standing tables are one moment', () => {
  // The second table never stands, so its limits change nothing.
  assert.deepEqual(moments([table({}), table({ s: 1300, e: 1300 })]), [{ from: -Infinity, to: Infinity, idx: [0] }]);
});

test('moments come in time order whatever the order of the tables', () => {
  assert.deepEqual(moments([table({ s: 1400 }), table({ e: 1300 })]), [
    { from: -Infinity, to: 1300, idx: [1] },
    { from: 1300, to: 1400, idx: [] },
    { from: 1400, to: Infinity, idx: [0] },
  ]);
});

test('a departure before the start counts as the start', () => {
  assert.deepEqual(interval({ t: '19:30', d: 60, left: 1100 }, SIM), { from: 1170, to: 1170, ready: 1190 });
});
