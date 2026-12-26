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
  assert.deepEqual([...storage.map.keys()], [PENDING_KEY + 'c ' + A + ' 31/12'], 'now it is its own');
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
  none.write(null, A, '31/12');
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
  b.write(null, B, '31/12');
  assert.deepEqual([...storage.map.keys()], [PENDING_KEY + 'a ' + A + ' 31/12']);
  assert.deepEqual((await b.take('31/12', A)).ops, [op('1')]);
});

test('what this tab keeps for one server survives its work on another', async () => {
  const storage = fakeStorage();
  const a = store(storage, null, 'a');
  a.write(record([op('1')]));
  a.write(record([op('2')], '31/12', B));
  a.write(null, B, '31/12');
  assert.deepEqual((await a.take('31/12', A)).ops, [op('1')]);
});

test('an empty record of a closed tab goes, whatever its server', async () => {
  const storage = fakeStorage();
  store(storage, null, 'a').write(record([], '24/12', B));
  await store(storage, null, 'b').take('31/12', A);
  assert.equal(storage.map.size, 0);
});

test('one record for each evening; what waits is listed, counted and dropped', async () => {
  const storage = fakeStorage();
  const net = network();
  const a = store(storage, net(), 'a');
  const b = store(storage, net(), 'b');
  a.write({ ...record([op('1')]), n: 2 });
  a.write(record([op('2')], '24/12'));
  a.write(record([], '1/1'));
  a.write(record([op('3')], '31/12', B));
  b.write(record([op('4')], 'open elsewhere'));
  assert.deepEqual(await a.waiting(A), [
    { name: '31/12', count: 2 },
    { name: '24/12', count: 1 },
  ]);
  assert.ok(a.holds(A, '24/12'));
  await a.drop(A);
  assert.ok(!a.holds(A, '24/12'));
  assert.deepEqual(await a.waiting(A), []);
  assert.equal((await a.waiting(B)).length, 1);
  assert.equal((await b.waiting(A)).length, 1, 'what another open tab sends is left to it');
});

/** A storage whose page dies after k more changes: nothing later reaches it. */
function dying(storage, k) {
  return {
    ...storage,
    get length() {
      return storage.map.size;
    },
    setItem: (key, v) => k-- > 0 && storage.setItem(key, v),
    removeItem: (key) => k-- > 0 && storage.removeItem(key),
  };
}

test('a page closed while it takes over: nothing is lost, nothing is there twice', async () => {
  for (const k of [0, 1, 2, 3]) {
    const storage = fakeStorage();
    store(storage, null, 'a').write(record([op('1')]));
    store(storage, null, 'b').write(record([op('2')]));
    await store(dying(storage, k), null, 'c').take('31/12', A);
    const d = store(storage, null, 'd');
    assert.equal(d.count(A), 2, `counted after ${k} changes`);
    assert.deepEqual(await d.waiting(A), [{ name: '31/12', count: 2 }], `listed after ${k} changes`);
    const got = await d.take('31/12', A);
    assert.deepEqual(got.ops, [op('1'), op('2')], `sent after ${k} changes`);
    assert.equal(got.n, 2);
    assert.equal(storage.map.size, 1);
  }
});

test('no room for one more record until the old ones go: it is still kept', async () => {
  const storage = fakeStorage();
  store(storage, null, 'a').write(record([op('1')]));
  const set = storage.setItem;
  storage.setItem = (key, v) => {
    if (storage.map.size && !storage.map.has(key)) throw new Error('QuotaExceededError');
    set.call(storage, key, v);
  };
  assert.deepEqual((await store(storage, null, 'b').take('31/12', A)).ops, [op('1')]);
  assert.deepEqual([...storage.map.keys()], [PENDING_KEY + 'b ' + A + ' 31/12']);
});

test('two records that name each other: the changes are not lost', async () => {
  const storage = fakeStorage();
  store(storage, null, 'a').write(record([op('1')]));
  const at = time;
  // "a" did not answer: "b" takes its record and is closed before writing again.
  const first = await store(storage, null, 'b').take('31/12', A);
  assert.equal(first.at, at, 'what is handed over keeps the time of the changes');
  // "a" takes it back, and its page dies before it removes the other one.
  await store(dying(storage, 1), null, 'a').take('31/12', A);
  const c = store(storage, null, 'c');
  assert.equal(c.count(A), 1);
  assert.deepEqual((await c.take('31/12', A)).ops, [op('1')]);
});
