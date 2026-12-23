// The changes not yet accepted, kept on the device, one record for each tab.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PENDING_KEY, pendingStore } from '../../src/ui/live/pending.js';

function fakeStorage() {
  const map = new Map();
  return {
    map,
    full: false,
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => map.get(k) ?? null,
    setItem(k, v) {
      if (this.full) throw new Error('QuotaExceededError');
      map.set(k, String(v));
    },
    removeItem: (k) => map.delete(k),
  };
}

/** Channels of the tabs that are alive: a message reaches all the others. */
function network() {
  const open = new Set();
  return () => {
    const c = {
      onmessage: null,
      postMessage: (data) => {
        for (const o of open) if (o !== c) queueMicrotask(() => o.onmessage?.({ data }));
      },
      close: () => open.delete(c),
    };
    open.add(c);
    return c;
  };
}

const A = 'http://a:8080';
const B = 'http://b:8080';
const record = (ops, name = '31/12', server = A) => ({ server, name, client: 'me', base: { t: {} }, ops });
const op = (id) => ({ k: 't', id, v: null });
let time = 0;
const store = (storage, channel, tab) =>
  pendingStore({ storage, channel, tab, later: (fn) => setTimeout(fn, 5), now: () => ++time });

test('a tab takes what a closed tab left, in the order written', async () => {
  const storage = fakeStorage();
  const net = network();
  const a = store(storage, net(), 'a');
  const b = store(storage, net(), 'b');
  a.write(record([op('1')]));
  b.write(record([op('2')]));
  a.close();
  b.close();
  const c = store(storage, net(), 'c');
  const got = await c.take('31/12', A);
  assert.deepEqual(got.ops, [op('1'), op('2')]);
  assert.deepEqual([...storage.map.keys()], [PENDING_KEY + 'c ' + A], 'now it is its own');
});

test('what a tab still open is sending is not taken', async () => {
  const storage = fakeStorage();
  const net = network();
  store(storage, net(), 'a').write(record([op('1')]));
  assert.equal(await store(storage, net(), 'b').take('31/12', A), null);
  assert.equal(storage.map.size, 1);
});

test('its own record is taken again, another evening is left', async () => {
  const storage = fakeStorage();
  const a = store(storage, null, 'a');
  a.write(record([op('1')]));
  store(storage, null, 'b').write(record([op('2')], '24/12'));
  assert.deepEqual((await a.take('31/12', A)).ops, [op('1')]);
  assert.equal(storage.map.size, 2);
});

test('unreadable or old data is dropped', async () => {
  const storage = fakeStorage();
  storage.map.set(PENDING_KEY + 'x', '{not json');
  storage.map.set(PENDING_KEY + 'y', JSON.stringify({ v: 1, name: '31/12', base: {}, ops: [op('1')] }));
  storage.map.set(PENDING_KEY + 'z', JSON.stringify({ v: 2, server: A, name: '31/12', base: {}, ops: [null] }));
  storage.map.set(PENDING_KEY + 'w', JSON.stringify({ v: 2, name: '31/12', base: {}, ops: [op('1')] }));
  assert.equal(await store(storage, null, 'a').take('31/12', A), null);
  assert.equal(storage.map.size, 0);
});

test('a full or missing storage never fails, and keeps nothing stale', async () => {
  const storage = fakeStorage();
  const a = store(storage, null, 'a');
  a.write(record([op('1')]));
  storage.full = true;
  a.write(record([op('1'), op('2')]));
  assert.equal(storage.map.size, 0);
  const none = pendingStore({ storage: undefined, channel: null, tab: 'n' });
  none.write(record([]));
  none.write(null, A);
  assert.equal(await none.take('31/12', A), null);
});

test('the same name on another server: not taken, not removed, found again', async () => {
  const storage = fakeStorage();
  const net = network();
  const a = store(storage, net(), 'a');
  a.write(record([op('1')]));
  a.close();
  const b = store(storage, net(), 'b');
  assert.equal(await b.take('31/12', B), null);
  b.write(record([op('2')], '31/12', B));
  b.write(null, B);
  assert.deepEqual([...storage.map.keys()], [PENDING_KEY + 'a ' + A]);
  assert.deepEqual((await b.take('31/12', A)).ops, [op('1')]);
});

test('what this tab keeps for one server survives its work on another', async () => {
  const storage = fakeStorage();
  const a = store(storage, null, 'a');
  a.write(record([op('1')]));
  a.write(record([op('2')], '31/12', B));
  a.write(null, B);
  assert.deepEqual((await a.take('31/12', A)).ops, [op('1')]);
});

test('an empty record of a closed tab goes, whatever its server', async () => {
  const storage = fakeStorage();
  store(storage, null, 'a').write(record([], '24/12', B));
  await store(storage, null, 'b').take('31/12', A);
  assert.equal(storage.map.size, 0);
});
