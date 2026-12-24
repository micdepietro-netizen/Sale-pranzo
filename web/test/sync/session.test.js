import assert from 'node:assert/strict';
import { test } from 'node:test';
import { serverApi } from '../../src/sync/api.js';
import { Session } from '../../src/sync/session.js';
import { applyOps, emptyDoc } from '../../src/sync/doc.js';
import { FakeServer, settle } from './fakeserver.js';
import { pendingStore } from '../../src/ui/live/pending.js';

const table = (id, x) => ({ id, x, y: 0 });
const docWith = (...tables) => ({ ...emptyDoc(), t: Object.fromEntries(tables.map((t) => [t.id, t])) });

/** Un dispositivo: sessione più quello che mostra. */
function device(server, client) {
  const d = { client, shown: null, changes: [], status: [], retries: [] };
  d.session = new Session({
    api: server.api(client),
    client,
    by: client,
    onChange: (view, what) => {
      d.shown = view;
      d.changes.push(what);
    },
    onStatus: (s, x) => d.status.push(x === undefined ? s : `${s}:${x}`),
    later: (fn, ms) => d.retries.push([fn, ms]),
  });
  /** Il dispositivo modifica la pianta partendo da quello che vede. */
  d.edit = (fn) => {
    const next = structuredClone(d.session.view());
    fn(next);
    return d.session.change(next);
  };
  return d;
}

async function twoDevices() {
  const server = new FakeServer();
  const a = device(server, 'A');
  const b = device(server, 'B');
  await a.session.saveAs('31/12', docWith(table('t1', 100), table('t2', 200)));
  await b.session.openSerata('31/12');
  server.queue('A').length = 0;
  server.queue('B').length = 0;
  return { server, a, b };
}

test('save and open a shared evening', async () => {
  const { a, b } = await twoDevices();
  assert.equal(a.session.open, true);
  assert.equal(b.session.seq, 1);
  assert.deepEqual(b.session.view().t.t1, table('t1', 100));
  assert.deepEqual(a.status, ['open:31/12']);
});

test('a change reaches the other device; the sender is confirmed', async () => {
  const { server, a, b } = await twoDevices();
  const ops = a.edit((d) => (d.t.t1.x = 150));
  assert.deepEqual(ops, [{ k: 't', id: 't1', v: table('t1', 150) }]);
  assert.equal(a.session.waiting, 1);
  assert.equal(a.session.unsent, true);
  await settle();
  assert.equal(a.session.unsent, false, 'the server has it');
  server.deliver('A', a.session);
  assert.equal(a.session.waiting, 0);
  assert.deepEqual(a.changes, [], 'own changes are not shown again');
  server.deliver('B', b.session);
  assert.equal(b.shown.t.t1.x, 150);
  assert.deepEqual([...b.changes[0].t], ['t1']);
  assert.deepEqual(a.session.view(), b.session.view());
  assert.ok(a.status.includes('saved'));
});

test('no change, nothing sent', async () => {
  const { a } = await twoDevices();
  assert.deepEqual(
    a.edit(() => {}),
    [],
  );
  assert.equal(a.session.waiting, 0);
});

test('two people on different tables at the same time: both changes stay', async () => {
  const { server, a, b } = await twoDevices();
  a.edit((d) => (d.t.t1.x = 111));
  b.edit((d) => (d.t.t2.x = 222));
  await settle();
  server.deliver('A', a.session);
  server.deliver('B', b.session);
  for (const d of [a, b]) {
    assert.deepEqual([d.session.view().t.t1.x, d.session.view().t.t2.x], [111, 222]);
    assert.equal(d.session.waiting, 0);
  }
});

test('two people on the same table: the one the server takes last wins everywhere', async () => {
  const { server, a, b } = await twoDevices();
  a.edit((d) => (d.t.t1.x = 111));
  b.edit((d) => (d.t.t1.x = 999));
  await settle();
  // B sees A's change arrive while its own is still pending: B keeps showing its own.
  server.deliver('B', b.session, 1);
  assert.equal(b.session.view().t.t1.x, 999);
  server.deliver('B', b.session);
  server.deliver('A', a.session);
  assert.equal(a.session.view().t.t1.x, 999);
  assert.equal(b.session.view().t.t1.x, 999);
  assert.equal(a.shown.t.t1.x, 999, 'A is told to show it');
});

test('changes made while one is being sent go together in the next request', async () => {
  const { server, a, b } = await twoDevices();
  a.edit((d) => (d.t.t1.x = 1));
  a.edit((d) => (d.t.t1.x = 2));
  a.edit((d) => (d.t.t2.x = 3));
  assert.equal(a.session.waiting, 3, 'the first is in flight, the other two wait');
  await settle();
  await settle();
  assert.equal(server.queue('B').length, 2, 'the two waiting ones left in one request');
  server.deliver('A', a.session);
  server.deliver('B', b.session);
  assert.equal(a.session.waiting, 0);
  assert.deepEqual([b.session.view().t.t1.x, b.session.view().t.t2.x], [2, 3]);
});

test('a lost message makes the device reread the evening', async () => {
  const { server, a, b } = await twoDevices();
  a.edit((d) => (d.t.t1.x = 1));
  await settle();
  a.edit((d) => (d.t.t1.x = 2));
  await settle();
  server.queue('B').shift();
  server.deliver('B', b.session);
  await settle();
  assert.equal(b.session.seq, 3);
  assert.equal(b.shown.t.t1.x, 2);
  assert.equal(b.changes.at(-1), null, 'everything is shown again');
});

test('messages out of order: the late one is ignored after rereading', async () => {
  const { server, a, b } = await twoDevices();
  a.edit((d) => (d.t.t1.x = 1));
  await settle();
  a.edit((d) => (d.t.t1.x = 2));
  await settle();
  const q = server.queue('B');
  q.reverse();
  server.deliver('B', b.session);
  await settle();
  assert.equal(b.session.view().t.t1.x, 2);
  assert.equal(b.session.seq, 3);
});

test('a reread while a change is in flight does not leave it pending', async () => {
  const { server, a, b } = await twoDevices();
  b.edit((d) => (d.t.t2.x = 5));
  await settle();
  // B's channel dropped and came back: it rereads, which already contains its change.
  await b.session.reconnected();
  server.deliver('B', b.session);
  assert.equal(b.session.waiting, 0);
  assert.equal(b.session.view().t.t2.x, 5);
  assert.deepEqual(a.session.view().t.t2.x, 200, 'A has not received it yet');
});

test('the confirmation arriving after a reread drops the pending change', async () => {
  const server = new FakeServer();
  const a = device(server, 'A');
  await a.session.saveAs('s', docWith(table('t1', 0)));
  server.queue('A').length = 0;
  const api = server.api('A');
  let release;
  const slow = new Promise((r) => (release = r));
  a.session.api = { ...api, ops: async (body) => (await slow, api.ops(body)) };
  server.queues.set('A', []);
  a.edit((d) => (d.t.t1.x = 7));
  // Meanwhile the server already has it (another path) and A rereads.
  await api.ops({ name: 's', ops: [{ k: 't', id: 't1', v: table('t1', 7) }], client: 'other' });
  await a.session.resync();
  release();
  await settle();
  await settle();
  assert.equal(a.session.view().t.t1.x, 7);
  server.deliver('A', a.session);
  assert.equal(a.session.waiting, 0);
});

test('offline: the change waits and is sent again later', async () => {
  const { server, a, b } = await twoDevices();
  server.offline = true;
  a.edit((d) => (d.t.t1.x = 42));
  await settle();
  assert.equal(a.session.waiting, 1);
  assert.match(a.status.at(-1), /^offline:rete assente/);
  assert.equal(a.retries[0][1], 500);
  a.retries.shift()[0]();
  await settle();
  assert.equal(a.retries[0][1], 1000, 'waits longer each time');
  server.offline = false;
  a.retries.shift()[0]();
  await settle();
  server.deliver('A', a.session);
  server.deliver('B', b.session);
  assert.equal(a.session.waiting, 0);
  assert.equal(b.session.view().t.t1.x, 42);
});

test('the retry wait has a ceiling', async () => {
  const { server, a } = await twoDevices();
  server.offline = true;
  a.edit((d) => (d.t.t1.x = 1));
  for (let i = 0; i < 8; i++) {
    await settle();
    a.retries.shift()[0]();
  }
  await settle();
  assert.equal(a.retries.at(-1)[1], 10000);
});

test('an evening deleted elsewhere closes the session', async () => {
  const { server, a, b } = await twoDevices();
  server.delete('31/12');
  server.deliver('B', b.session);
  assert.equal(b.session.open, false);
  assert.deepEqual(b.status.slice(-2), ['gone:31/12', 'closed']);
  a.edit((d) => (d.t.t1.x = 1));
  await settle();
  assert.equal(a.session.open, false, 'sending to a deleted evening closes it too');
  assert.ok(a.status.includes('gone:31/12'));
  assert.deepEqual(a.session.change(docWith()), [], 'closed: nothing is sent');
});

test('rereading a deleted evening closes it; other errors keep it open', async () => {
  const { server, a } = await twoDevices();
  server.offline = true;
  await a.session.resync();
  assert.equal(a.session.open, true);
  server.offline = false;
  server.serate.clear();
  await a.session.resync();
  assert.equal(a.session.open, false);
  await a.session.resync();
});

test('someone saves over the evening: the others reread it', async () => {
  const { server, a, b } = await twoDevices();
  await a.session.saveAs('31/12', docWith(table('n', 5)));
  server.deliver('A', a.session);
  server.deliver('B', b.session);
  await settle();
  assert.deepEqual(Object.keys(b.shown.t), ['n']);
  assert.deepEqual(a.changes, [], 'the saver does not reload');
});

test('messages for another evening or of other kinds are ignored', async () => {
  const { a } = await twoDevices();
  a.session.receive({ type: 'ops', name: 'altra', seq: 5, ops: [] });
  a.session.receive({ type: 'list', name: '31/12' });
  assert.equal(a.session.seq, 1);
  a.session.close();
  a.session.receive({ type: 'ops', name: '31/12', seq: 2, ops: [] });
  assert.equal(a.session.seq, 1);
});

test('an evening closed while sending stops there', async () => {
  const { server, a } = await twoDevices();
  a.edit((d) => (d.t.t1.x = 1));
  a.session.close();
  await settle();
  assert.equal(server.serate.get('31/12').doc.t.t1.x, 1, 'the request already left');
  assert.equal(a.session.waiting, 0);
  assert.deepEqual(applyOps(emptyDoc(), []), emptyDoc());
});

/** What a tab keeps on the device, in memory. */
function memory() {
  const m = { kept: null };
  m.write = (record) => (m.kept = record && structuredClone(record));
  m.take = async (name, server) => (m.kept?.name === name && m.kept.server === server ? structuredClone(m.kept) : null);
  return m;
}

function keeping(server, client, store, base = 'http://a') {
  const d = { status: [], retries: [] };
  d.session = new Session({
    api: { ...server.api(client), base },
    client,
    by: client,
    store,
    onChange: () => {},
    onStatus: (s) => d.status.push(s),
    later: (fn) => d.retries.push(fn),
  });
  d.edit = (fn) => {
    const next = structuredClone(d.session.view());
    fn(next);
    return d.session.change(next);
  };
  return d;
}

/** A device whose changes did not reach the server before the page closed. */
async function closedOffline() {
  const server = new FakeServer();
  const store = memory();
  const a = keeping(server, 'A', store);
  await a.session.saveAs('31/12', docWith(table('t1', 100), table('t2', 200)));
  server.offline = true;
  a.edit((d) => (d.t.t1.x = 111));
  await settle();
  a.edit((d) => (d.t.t3 = table('t3', 300)));
  server.offline = false;
  return { server, store };
}

test('a change not accepted is kept at every change and removed when confirmed', async () => {
  const server = new FakeServer();
  const store = memory();
  const a = keeping(server, 'A', store);
  await a.session.saveAs('31/12', docWith(table('t1', 100)));
  a.edit((d) => (d.t.t1.x = 111));
  assert.equal(store.kept.name, '31/12');
  assert.equal(store.kept.base.t.t1.x, 100, 'the base it started from');
  assert.deepEqual(store.kept.ops, [{ k: 't', id: 't1', v: table('t1', 111), w: table('t1', 100), s: true }]);
  await settle();
  assert.deepEqual(store.kept.ops, []);
  assert.equal(store.kept.base.t.t1.x, 111);
  server.deliver('A', a.session);
  assert.equal(store.kept.base.t.t1.x, 111);
  a.session.close();
  assert.equal(store.kept, null);
});

test('changes kept are merged and sent at the next connection', async () => {
  const { server, store } = await closedOffline();
  const b = keeping(server, 'B', memory());
  await b.session.openSerata('31/12');
  b.edit((d) => (d.t.t2.x = 222));
  await settle();
  const again = keeping(server, 'A', store);
  const view = await again.session.openSerata('31/12');
  assert.deepEqual([view.t.t1.x, view.t.t2.x, view.t.t3.x], [111, 222, 300]);
  await settle();
  const doc = server.serate.get('31/12').doc;
  assert.deepEqual([doc.t.t1.x, doc.t.t2.x, doc.t.t3.x], [111, 222, 300]);
  assert.deepEqual(store.kept.ops, []);
});

test('the evening was deleted meanwhile: told once, nothing kept', async () => {
  const { server, store } = await closedOffline();
  server.delete('31/12');
  const again = keeping(server, 'A', store);
  await assert.rejects(again.session.openSerata('31/12'), { status: 404 });
  assert.deepEqual(again.status, ['missing', 'gone']);
  assert.equal(store.kept, null);
});

test('deleted with nothing to send: no message', async () => {
  const server = new FakeServer();
  const a = keeping(server, 'A', memory());
  await assert.rejects(a.session.openSerata('31/12'), { status: 404 });
  assert.deepEqual(a.status, ['missing']);
});

test('closing a session never opened leaves what is kept', async () => {
  const { server, store } = await closedOffline();
  keeping(server, 'A', store).session.close();
  assert.equal(store.kept.ops.length, 2);
});

test('without a server the changes are recorded on top of what was kept', async () => {
  const { server, store } = await closedOffline();
  const offline = new Session({ client: 'A', by: 'A', store, server: 'http://a', onChange: () => {} });
  offline.restore(store.kept);
  assert.equal(offline.view().t.t3.x, 300);
  const next = structuredClone(offline.view());
  next.t.t2.x = 250;
  offline.change(next);
  assert.equal(store.kept.ops.length, 3);
  const again = keeping(server, 'A', store);
  const view = await again.session.openSerata('31/12');
  assert.deepEqual([view.t.t1.x, view.t.t2.x, view.t.t3.x], [111, 250, 300]);
});

test('changes waiting for one server are not sent to another with the same evening', async () => {
  const { server, store } = await closedOffline();
  assert.equal(store.kept.server, 'http://a');
  const other = new FakeServer();
  await keeping(other, 'B', memory(), 'http://b').session.saveAs('31/12', docWith(table('t9', 900)));
  // A device has one store: what it keeps for the first server is not for this one.
  const there = keeping(other, 'A', { take: store.take, write: () => {} }, 'http://b');
  const view = await there.session.openSerata('31/12');
  await settle();
  assert.deepEqual(Object.keys(view.t), ['t9']);
  assert.deepEqual(Object.keys(other.serate.get('31/12').doc.t), ['t9']);
  const back = await keeping(server, 'A', store).session.openSerata('31/12');
  await settle();
  assert.equal(back.t.t1.x, 111);
  assert.equal(server.serate.get('31/12').doc.t.t1.x, 111);
});

test('the access code is never in what is kept', async () => {
  const server = new FakeServer();
  const store = memory();
  const api = serverApi('server:8080/?x=1', '123456');
  const session = new Session({ api: { ...server.api('A'), base: api.base }, client: 'A', by: 'A', store });
  await session.saveAs('31/12', docWith(table('t1', 100)));
  assert.ok(!JSON.stringify(store.kept).includes('123456'));
  assert.equal(store.kept.server, 'http://server:8080');
});

/** A device with a real record store, on a shared storage. */
function tab(server, client, storage, tabId, { alive = true } = {}) {
  const channel = alive ? storage.channel() : null;
  const store = pendingStore({ storage, channel, tab: tabId, later: (fn) => setTimeout(fn, 1) });
  const d = { status: [], retries: [], conflicts: [], shown: [], store, channel };
  d.session = new Session({
    api: { ...server.api(tabId), base: 'http://a' },
    client,
    sender: `${client}#${tabId}`,
    by: client,
    store,
    onChange: (view) => d.shown.push(view),
    onStatus: (s, x) => d.status.push(x === undefined ? s : `${s}:${x}`),
    onConflicts: (list, about) => d.conflicts.push({ list, ...about }),
    later: (fn) => d.retries.push(fn),
  });
  d.edit = (fn) => {
    const next = structuredClone(d.session.view());
    fn(next);
    return d.session.change(next);
  };
  return d;
}

function disk() {
  const map = new Map();
  const channels = new Set();
  return {
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    channel() {
      const c = {
        postMessage: (data) => {
          for (const o of channels) if (o !== c) queueMicrotask(() => o.onmessage?.({ data }));
        },
        close: () => channels.delete(c),
      };
      channels.add(c);
      return c;
    },
  };
}

const later = () => new Promise((r) => setTimeout(r, 10));

async function offlineMove() {
  const server = new FakeServer();
  const storage = disk();
  const a = tab(server, 'A', storage, 'a1');
  const b = tab(server, 'B', disk(), 'b1');
  await a.session.saveAs('31/12', docWith(table('t1', 100), table('t2', 200)));
  await b.session.openSerata('31/12');
  server.offline = true;
  a.edit((d) => (d.t.t1.x = 111));
  await later();
  server.offline = false;
  return { server, storage, a, b };
}

const onServer = (server, name = '31/12') => server.serate.get(name).doc;

test('back after a silence: what the other changed meanwhile is not overwritten', async () => {
  const { server, a, b } = await offlineMove();
  b.edit((d) => (d.t.t1.x = 999));
  await later();
  a.retries.shift()();
  await later();
  assert.equal(onServer(server).t.t1.x, 999);
  assert.equal(a.session.view().t.t1.x, 999);
  assert.equal(a.shown.at(-1).t.t1.x, 999, 'their version is shown');
  assert.equal(a.session.unsent, false);
  assert.equal(a.conflicts.length, 1);
  assert.deepEqual([a.conflicts[0].name, a.conflicts[0].list[0].id], ['31/12', 't1']);
});

test('back after a silence: a change to another table goes through, without a notice', async () => {
  const { server, a, b } = await offlineMove();
  b.edit((d) => (d.t.t2.x = 222));
  await later();
  await a.session.reconnected();
  await later();
  assert.deepEqual([onServer(server).t.t1.x, onServer(server).t.t2.x], [111, 222]);
  assert.deepEqual(a.conflicts, []);
});

test('a request whose answer was lost is not sent twice', async () => {
  const server = new FakeServer();
  const a = tab(server, 'A', disk(), 'a1');
  await a.session.saveAs('31/12', docWith(table('t1', 100)));
  const api = a.session.api;
  a.session.api = {
    ...api,
    ops: async (body) => {
      await api.ops(body);
      throw Object.assign(new Error('lost'), { status: 0 });
    },
  };
  a.edit((d) => (d.t.t1.x = 111));
  await later();
  a.session.api = api;
  const seq = server.serate.get('31/12').seq;
  a.retries.shift()();
  await later();
  assert.equal(server.serate.get('31/12').seq, seq);
  assert.equal(a.session.unsent, false);
  assert.deepEqual(a.conflicts, []);
});

test('changes waiting for an evening stay when another one is opened or saved', async () => {
  for (const go of ['open', 'save']) {
    const { server, storage, a, b } = await offlineMove();
    await b.session.saveAs('24/12', docWith(table('n', 1)));
    if (go === 'open') await a.session.openSerata('24/12');
    else await a.session.saveAs('1/1', docWith(table('m', 1)));
    assert.deepEqual(await a.store.waiting('http://a'), [{ name: '31/12', count: 1 }]);
    const out = tab(server, 'A', storage, 'a1', { alive: false });
    await out.session.deliver(await out.store.take('31/12', 'http://a'));
    assert.equal(onServer(server).t.t1.x, 111);
    assert.equal(out.session.open, false);
    assert.deepEqual(await a.store.waiting('http://a'), []);
  }
});

test('delivering to a deleted evening says it and keeps nothing', async () => {
  const { server, storage, a } = await offlineMove();
  a.session.close();
  server.delete('31/12');
  const out = tab(server, 'A', storage, 'a2');
  a.channel.close();
  await out.session.deliver(await out.store.take('31/12', 'http://a'));
  assert.deepEqual(out.status, ['gone:31/12', 'closed']);
  assert.equal(storage.length, 0);
});

test('delivering while the server is silent keeps the changes for later', async () => {
  const { server, storage, a } = await offlineMove();
  a.session.close();
  server.offline = true;
  const out = tab(server, 'A', storage, 'a1', { alive: false });
  await out.session.deliver(await out.store.take('31/12', 'http://a'));
  assert.equal(out.session.open, false);
  assert.deepEqual(await out.store.waiting('http://a'), [{ name: '31/12', count: 1 }]);
});

test('two tabs of one browser see each other changes', async () => {
  const server = new FakeServer();
  const storage = disk();
  const one = tab(server, 'A', storage, 'a1');
  const two = tab(server, 'A', storage, 'a2');
  await one.session.saveAs('31/12', docWith(table('t1', 100)));
  await two.session.openSerata('31/12');
  server.queue('a1').length = 0;
  server.queue('a2').length = 0;
  one.edit((d) => (d.t.t1.x = 111));
  await later();
  server.deliver('a2', two.session);
  assert.equal(two.session.view().t.t1.x, 111);
  assert.equal(two.shown.at(-1).t.t1.x, 111);
});

test('a frozen tab that sends again what another one already sent does no harm', async () => {
  for (const meanwhile of [false, true]) {
    const { server, storage, a, b } = await offlineMove();
    // Frozen: it answers no ping, and its retry timer does not run.
    a.channel.close();
    const other = tab(server, 'A', storage, 'a2');
    await other.session.openSerata('31/12');
    await later();
    assert.equal(onServer(server).t.t1.x, 111);
    if (meanwhile) {
      b.session.receive({ type: 'ops', name: '31/12', seq: 2, ops: [] });
      await b.session.resync();
      b.edit((d) => (d.t.t1.x = 999));
      await later();
    }
    const seq = server.serate.get('31/12').seq;
    a.retries.shift()();
    await later();
    assert.equal(server.serate.get('31/12').seq, seq, 'nothing is sent');
    assert.equal(onServer(server).t.t1.x, meanwhile ? 999 : 111);
  }
});

test('a change queued behind a request is checked when its record was taken meanwhile', async () => {
  const server = new FakeServer();
  const storage = disk();
  const a = tab(server, 'A', storage, 'a1');
  const b = tab(server, 'B', disk(), 'b1');
  await a.session.saveAs('31/12', docWith(table('t1', 100), table('t2', 200)));
  await b.session.openSerata('31/12');
  const api = a.session.api;
  let release;
  const frozen = new Promise((r) => (release = r));
  a.session.api = { ...api, ops: async (body) => (await api.ops(body), await frozen, { seq: 2 }) };
  a.edit((d) => (d.t.t1.x = 111));
  a.edit((d) => (d.t.t2.x = 222));
  a.channel.close();
  const other = tab(server, 'A', storage, 'a2');
  await other.session.openSerata('31/12');
  await later();
  await b.session.resync();
  b.edit((d) => (d.t.t2.x = 999));
  await later();
  a.session.api = api;
  release();
  await later();
  assert.equal(onServer(server).t.t2.x, 999);
});

const seat = (d, id, p) => Object.assign(d.t[id], { p, pp: 1 });

/** Two devices on an evening with a group to seat. */
async function withGroup() {
  const server = new FakeServer();
  const a = device(server, 'A');
  const b = device(server, 'B');
  a.conflicts = [];
  a.session.onConflicts = (list) => a.conflicts.push(...list);
  await a.session.saveAs('31/12', {
    ...docWith(table('t1', 100), table('t2', 200)),
    r: { 7: { id: 7, n: 'Rossi' } },
    ro: ['7'],
  });
  await b.session.openSerata('31/12');
  server.queue('A').length = 0;
  server.queue('B').length = 0;
  return { server, a, b };
}

test('a change queued behind a request keeps what another device did meanwhile to the same table', async () => {
  const { server, a, b } = await withGroup();
  b.edit((d) => seat(d, 't1', 7));
  await settle();
  a.edit((d) => (d.t.t2.x = 222));
  a.edit((d) => (d.t.t1.x = 111));
  // Theirs arrives before the answer to the first request.
  server.deliver('A', a.session, 1);
  await settle();
  await settle();
  const { t1, t2 } = server.serate.get('31/12').doc.t;
  assert.deepEqual([t1.x, t1.p, t2.x], [111, 7, 222]);
  assert.deepEqual(a.conflicts, []);
});

test('a change queued behind a request is not sent over the same thing changed by another device', async () => {
  const { server, a, b } = await withGroup();
  b.edit((d) => (d.t.t1.x = 999));
  await settle();
  a.edit((d) => (d.t.t2.x = 222));
  a.edit((d) => (d.t.t1.x = 111));
  server.deliver('A', a.session, 1);
  await settle();
  await settle();
  assert.equal(server.serate.get('31/12').doc.t.t1.x, 999);
  assert.equal(a.session.view().t.t1.x, 999);
  assert.equal(a.shown.t.t1.x, 999);
  assert.deepEqual(
    a.conflicts.map((c) => c.id),
    ['t1'],
  );
});

test('saving under a new name does not keep a seat in a group that is not there', async () => {
  const server = new FakeServer();
  const a = device(server, 'A');
  await a.session.saveAs('31/12', docWith({ ...table('t1', 100), p: 7, pp: 1 }));
  const { t1 } = server.serate.get('31/12').doc.t;
  assert.deepEqual([t1.p, t1.pp, a.session.view().t.t1.p], [null, undefined, null]);
});

/** The first request of ops is given up; land() makes the server take it after all. */
function late(server, d) {
  const api = d.session.api;
  let body;
  d.session.api = {
    ...api,
    ops: async (b) => {
      d.session.api = api;
      body = b;
      throw Object.assign(new Error('timeout'), { status: 0 });
    },
  };
  return () => api.ops(body);
}

test('a request given up that lands later is known by its content and takes nothing back', async () => {
  const { server, a, b } = await withGroup();
  const land = late(server, a);
  a.edit((d) => (d.t.t1.x = 111));
  await settle();
  a.retries.shift()[0]();
  await settle();
  server.deliver('A', a.session);
  server.deliver('B', b.session);
  b.edit((d) => (d.t.t1.x = 999));
  await settle();
  server.deliver('A', a.session);
  await land();
  server.deliver('A', a.session);
  await settle();
  server.deliver('A', a.session);
  assert.equal(server.serate.get('31/12').doc.t.t1.x, 999);
  assert.equal(a.session.view().t.t1.x, 999);
  assert.equal(a.session.waiting, 0);
});

test('a request given up that lands later does not take back a newer change made here', async () => {
  const { server, a } = await withGroup();
  const land = late(server, a);
  a.edit((d) => (d.t.t1.x = 111));
  await settle();
  a.retries.shift()[0]();
  await settle();
  a.edit((d) => (d.t.t1.x = 150));
  await settle();
  server.deliver('A', a.session);
  await land();
  server.deliver('A', a.session);
  await settle();
  assert.equal(server.serate.get('31/12').doc.t.t1.x, 150);
  assert.equal(a.session.view().t.t1.x, 150);
});

test('what was to be put back is dropped once another has written it, although it ends as it was', async () => {
  const { server, a } = await withGroup();
  const other = server.api('C');
  const set = (x) => other.ops({ name: '31/12', client: 'C', ops: [{ k: 't', id: 't1', v: table('t1', x) }] });
  const land = late(server, a);
  a.edit((d) => (d.t.t1.x = 111));
  await settle();
  a.retries.shift()[0]();
  await settle();
  await set(200);
  await land();
  // Heard of both, with the read before putting 200 back failing.
  server.offline = true;
  server.deliver('A', a.session);
  await settle();
  server.offline = false;
  await set(300);
  await set(111);
  server.deliver('A', a.session);
  a.retries.splice(0).forEach(([retry]) => retry());
  await settle();
  await settle();
  assert.equal(server.serate.get('31/12').doc.t.t1.x, 111);
});

test('a repair queued while not up to date is not sent once the group is back', async () => {
  const { server, a } = await withGroup();
  const other = server.api('C');
  const ops = (...list) => other.ops({ name: '31/12', client: 'C', ops: list });
  const group = { k: 'r', id: '8', v: { id: 8, n: 'Verdi' } };
  // A seat in a group that is not there, seen with no read possible: repaired.
  await ops({ k: 't', id: 't1', v: { ...table('t1', 100), p: 8 } });
  server.offline = true;
  a.session.hold();
  server.deliver('A', a.session);
  await settle();
  const [{ ops: queued }] = a.session.pending;
  assert.deepEqual([queued[0].mend, queued[0].s], [true, undefined], 'the repair waits, never sent');
  server.offline = false;
  await ops(group);
  server.deliver('A', a.session);
  a.retries.splice(0).forEach(([retry]) => retry());
  await settle();
  await settle();
  assert.equal(server.serate.get('31/12').doc.t.t1.p, 8);
});

test('a server that lost an accepted change gets it again', async () => {
  const { server, a } = await withGroup();
  const before = structuredClone(server.serate.get('31/12'));
  a.edit((d) => (d.t.t1.x = 111));
  await settle();
  server.deliver('A', a.session);
  server.serate.set('31/12', before);
  await a.session.reconnected();
  await settle();
  assert.equal(server.serate.get('31/12').doc.t.t1.x, 111);
  assert.equal(a.session.view().t.t1.x, 111);
});

test('many changes without the server are kept as one for each thing, counted one by one', async () => {
  const server = new FakeServer();
  const store = memory();
  const a = keeping(server, 'A', store);
  await a.session.saveAs('31/12', docWith(table('t1', 100), table('t2', 200)));
  server.offline = true;
  a.edit((d) => (d.t.t1.x = 0));
  await settle();
  for (let i = 1; i < 200; i++) a.edit((d) => (d.t[i % 2 ? 't2' : 't1'].x = i));
  assert.equal(store.kept.n, 200);
  // The first one had left already; then one for each table.
  assert.equal(store.kept.ops.length, 3);
  assert.equal(store.kept.ops[1].w.x, 200, 'the base of the first is kept');
});

test('what is kept is not compared with a read older than what has happened since', async () => {
  const server = new FakeServer();
  const store = memory();
  const a = keeping(server, 'A', store);
  const b = device(server, 'B');
  await a.session.saveAs('31/12', docWith(table('t1', 100)));
  await b.session.openSerata('31/12');
  a.session.close();
  // Kept: the person moved the table back to 100, having seen it at 111.
  store.kept = {
    server: 'http://a',
    name: '31/12',
    base: docWith(table('t1', 111)),
    ops: [{ k: 't', id: 't1', v: table('t1', 100), w: table('t1', 111) }],
    n: 1,
  };
  const api = a.session.api;
  let release;
  a.session.api = {
    ...api,
    get: async (name) => {
      const old = await api.get(name);
      await new Promise((r) => (release = r));
      a.session.api = api;
      return old;
    },
  };
  const opening = a.session.openSerata('31/12');
  await settle();
  b.edit((d) => (d.t.t1.x = 111));
  await settle();
  a.session.receive(server.queue('A').at(-1));
  release();
  await opening;
  await settle();
  await settle();
  assert.equal(server.serate.get('31/12').doc.t.t1.x, 100);
});

/** A device that also records what it could not put right. */
function watched(server, client) {
  const d = device(server, client);
  d.unsure = [];
  d.session.onUnsure = (things) => d.unsure.push(things.map((t) => `${t.k}:${t.id}`));
  return d;
}

async function three() {
  const server = new FakeServer();
  const [a, b, c] = ['A', 'B', 'C'].map((n) => watched(server, n));
  await a.session.saveAs('31/12', docWith({ ...table('t1', 100), rot: 0 }, table('t2', 200)));
  await b.session.openSerata('31/12');
  await c.session.openSerata('31/12');
  for (const n of ['A', 'B', 'C']) server.queue(n).length = 0;
  return { server, a, b, c };
}
const there = (server, id) => server.serate.get('31/12').doc.t[id];
const settleAll = async () => {
  for (let i = 0; i < 6; i++) await settle();
};

test('a message that never arrives: the answer tells, the evening is read and the person is told', async () => {
  const { server, a, b } = await three();
  b.edit((d) => (d.t.t1.x = 150));
  b.edit((d) => (d.t.t2.x = 250));
  await settleAll();
  server.queue('A').length = 0;
  a.edit((d) => (d.t.t1.rot = 1));
  await settleAll();
  assert.equal(a.shown.t.t2.x, 250, 'the evening was read again and shown');
  assert.deepEqual(a.unsure, [['t:t1']]);
  assert.equal(a.session.unsent, false);
});

test('a late message: the fields this person did not change are put back', async () => {
  const { server, a, b } = await three();
  b.edit((d) => (d.t.t1.x = 150));
  await settle();
  a.edit((d) => (d.t.t1.rot = 1));
  server.deliver('A', a.session);
  await settleAll();
  assert.deepEqual([there(server, 't1').x, there(server, 't1').rot], [150, 1]);
  assert.deepEqual([a.session.view().t.t1.x, a.session.view().t.t1.rot], [150, 1]);
  assert.equal(a.shown.t.t1.x, 150);
  assert.deepEqual(a.unsure, []);
});

test('a message that arrives while the evening is read again serves to put back', async () => {
  const { server, a, b } = await three();
  b.edit((d) => (d.t.t1.x = 150));
  await settle();
  const { get } = a.session.api;
  a.session.api.get = async (name) => {
    const serata = await get(name);
    server.deliver('A', a.session);
    return serata;
  };
  a.edit((d) => (d.t.t1.rot = 1));
  await settleAll();
  assert.deepEqual([there(server, 't1').x, there(server, 't1').rot], [150, 1]);
  assert.deepEqual(a.unsure, []);
});

test('what someone changed after is not put back over', async () => {
  const { server, a, b, c } = await three();
  b.edit((d) => (d.t.t1.x = 150));
  await settle();
  const { get } = a.session.api;
  a.session.api.get = async (name) => {
    a.session.api.get = get;
    server.deliver('C', c.session);
    c.edit((d) => (d.t.t1.x = 175));
    return get(name);
  };
  a.edit((d) => (d.t.t1.rot = 1));
  server.deliver('A', a.session);
  await settleAll();
  assert.equal(there(server, 't1').x, 175);
});

test('one repair for an answer, and none of a repair', async () => {
  const { server, a, b, c } = await three();
  b.edit((d) => (d.t.t1.x = 150));
  await settle();
  const { ops } = a.session.api;
  const sent = [];
  a.session.api.ops = (request) => {
    sent.push(request.ops);
    // Someone else again, just before the repair is taken.
    if (sent.length === 2) c.edit((d) => (d.t.t2.x = 260));
    return ops(request);
  };
  a.edit((d) => (d.t.t1.rot = 1));
  server.deliver('A', a.session);
  await settleAll();
  assert.equal(sent.length, 2, 'the change and one repair');
  assert.deepEqual(a.unsure, []);
});

test('two devices on the same table at once: both changes stay and it stops there', async () => {
  const { server, a, b } = await three();
  b.edit((d) => (d.t.t1.x = 150));
  a.edit((d) => (d.t.t1.rot = 1));
  // B's change reaches A before the answer to its own.
  server.deliver('A', a.session, 1);
  await settleAll();
  for (let i = 0; i < 4; i++) {
    server.deliver('A', a.session);
    server.deliver('B', b.session);
    await settleAll();
  }
  assert.equal(server.serate.get('31/12').seq, 4, 'two changes and one repair');
  for (const d of [a, b]) assert.deepEqual([d.session.view().t.t1.x, d.session.view().t.t1.rot], [150, 1]);
});

test('its own changes not echoed yet, and additions, raise nothing', async () => {
  const { server, a, b } = await three();
  a.edit((d) => (d.t.t1.x = 110));
  await settle();
  a.edit((d) => (d.t.t1.x = 120));
  await settle();
  assert.deepEqual(a.unsure, []);
  b.edit((d) => (d.t.t2.x = 250));
  await settle();
  server.queue('A').length = 0;
  a.edit((d) => {
    d.t.n = table('n', 5);
    delete d.t.t1;
  });
  await settleAll();
  assert.deepEqual(a.unsure, []);
});

test('an echo does not take away what waits for its answer: a failed write is sent again', async () => {
  const doc = { t: { a: { id: 'a', x: 1 } }, r: {}, ro: [], z: [], m: {} };
  let kept = null;
  let fail;
  const sent = [];
  const store = {
    write: (record) => (kept = structuredClone(record)),
    take: async () => (kept?.ops.length ? kept : null),
    left: async () => null,
    holds: () => true,
  };
  // The server comes back on the file it had: the change never got there.
  const api = {
    base: 'http://s',
    get: async () => ({ seq: 1, doc: structuredClone(doc) }),
    ops: () => new Promise((_, no) => (fail = no)),
  };
  const page = () => new Session({ api, client: 'x', by: 'A', onChange() {}, store, later: () => {} });
  const first = page();
  await first.openSerata('A');
  const moved = { id: 'a', x: 99 };
  first.change({ ...structuredClone(doc), t: { a: moved } });
  await settle();
  first.receive({ type: 'ops', name: 'A', seq: 2, from: 'x', ops: [{ k: 't', id: 'a', v: moved }] });
  assert.equal(first.unsent, true, 'only the answer says that it is in the file');
  fail(Object.assign(new Error('503'), { status: 503 }));
  await settle();
  api.ops = async ({ ops }) => (sent.push(...ops), { seq: 2 });
  await page().openSerata('A');
  await settle();
  assert.deepEqual(sent, [{ k: 't', id: 'a', v: moved }]);
});
