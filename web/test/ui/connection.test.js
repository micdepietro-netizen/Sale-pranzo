// The connection, driven with a fake server behind fetch and EventSource.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { restore } from '../../src/state/restore.js';
import { toDoc } from '../../src/sync/doc.js';
import { analyze } from '../../src/checks/analyze.js';
import { canUndo, ctx, env, rebuildFloor, remember, rememberZones, undo, undoDrops } from '../../src/ui/context.js';
import { add, replace, setCount, setField } from '../../src/ui/actions/bookings.js';
import * as actions from '../../src/ui/actions/evenings.js';
import { moveTo } from '../../src/ui/actions/tables.js';
import { firstArrange } from '../../src/ui/actions/arrange.js';
import {
  connect,
  disconnect,
  forget,
  leaveEvening,
  localChanged,
  openEvening,
  saveEvening,
  startServer,
  waitingCount,
} from '../../src/ui/live/connection.js';
import { connectionNote, live, othersOnEvening, sharing } from '../../src/ui/live/state.js';
import { dismiss, lastingText } from '../../src/ui/live/words.js';
import { busy, lasting, notice } from '../../src/ui/view.js';
import { FakeServer } from '../sync/fakeserver.js';

const items = new Map();
globalThis.localStorage = {
  get length() {
    return items.size;
  },
  key: (i) => [...items.keys()][i] ?? null,
  getItem: (k) => items.get(k) ?? null,
  setItem: (k, v) => items.set(k, String(v)),
  removeItem: (k) => items.delete(k),
};
// Other tabs that never answer: looking at their records takes PING_MS.
globalThis.BroadcastChannel = class {
  postMessage() {}
  close() {}
};
globalThis.window = { localStorage, BroadcastChannel };
globalThis.location = { protocol: 'http:' };

let server;
let down;
let stream;

globalThis.EventSource = class {
  static CLOSED = 2;
  constructor() {
    stream = this;
  }
  close() {}
};

/** The HTTP side of the fake server. */
let api;
let requests = 0;
let refusing = false;
globalThis.fetch = async (url, { method, body }) => {
  const { pathname, searchParams } = new URL(url);
  // A loop with no pause would never end: it is stopped here.
  if (++requests > 5000) throw new Error('requests in a loop');
  if (refusing && pathname !== '/api/ping') return { ok: false, status: 426, json: async () => ({ error: 'old' }) };
  if (down) throw new TypeError('down');
  const data = body && JSON.parse(body);
  const name = searchParams.get('name');
  const answer = (value) => ({ ok: true, status: 200, json: async () => structuredClone(value) });
  try {
    if (pathname === '/api/serata') {
      if (method === 'GET') return answer(await api.get(name));
      if (method === 'POST') return answer(await api.put(data));
      server.delete(name);
    }
    if (pathname === '/api/ops') return answer(await api.ops(data));
    return answer({});
  } catch (e) {
    return { ok: false, status: e.status, json: async () => ({ error: e.message }) };
  }
};

const wait = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const hello = async () => {
  stream.onmessage({ data: JSON.stringify({ type: 'hello', list: [] }) });
  await wait();
};
const lose = () => {
  down = true;
  stream.onerror();
};
const back = async () => {
  down = false;
  await hello();
};

const table = (id, x) => ({ id, x, y: 800, k: 1, h: [1, 1], p: null, sh: 'I', a: 0, rot: 0, mir: 0, in: 1 });
const move = (id, x) => {
  ctx.S.tables.find((t) => t.id === id).x = x;
  ctx.refresh();
};
const xOf = (name, id) => server.serate.get(name).doc.t[id].x;
let retry;
const later = (fn) => (retry = fn);

beforeEach(async () => {
  items.clear();
  down = false;
  server = new FakeServer();
  api = server.api('page');
  items.set('simSaleServer', JSON.stringify({ server: 'http://s', name: 'Anna', pin: '123456', client: 'me' }));
  ctx.S = restore({ tables: [table('a', 1500), table('b', 1800)], res: [], name: 'x' });
  rebuildFloor();
  ctx.sel = -1;
  ctx.changed = localChanged;
  // The page's refresh draws pictures: here only the checks and the changes.
  ctx.refresh = (light = false) => {
    ctx.A = analyze(ctx.S.tables, env(), true);
    if (!light) ctx.changed();
  };
  ctx.refresh();
  notice.value = '';
  lasting.value = [];
  await startServer(later);
  await hello();
  await saveEvening('31/12');
});
afterEach(() => {
  disconnect();
  live.offline = null;
});

/** What another device does while this one cannot reach the server. */
const elsewhere = async (name, fn, by = 'Marco') => {
  const s = server.serate.get(name);
  fn(s.doc);
  s.seq++;
  s.by = by;
};

/** The page is closed: nothing is told to the connection, only the storage stays. */
function closePage() {
  const left = [...items];
  disconnect();
  items.clear();
  left.forEach(([k, v]) => items.set(k, v));
}
async function reopenPage() {
  closePage();
  live.offline = null;
  await startServer(later);
}

test('a change made without the server goes out although another evening is open', async () => {
  await api.put({ name: '24/12', doc: toDoc(ctx.S, () => 'n') });
  lose();
  move('a', 1525);
  await wait();
  down = false;
  await openEvening('24/12');
  await hello();
  await wait(300);
  assert.equal(xOf('31/12', 'a'), 1525);
  assert.equal(ctx.S.name, '24/12');
  assert.equal(ctx.S.tables.find((t) => t.id === 'a').x, 1500, 'the screen is not touched');
});

test('their change stays and a notice names them', async () => {
  lose();
  move('a', 1525);
  await elsewhere('31/12', (d) => (d.t.a.x = 1700));
  await back();
  assert.equal(xOf('31/12', 'a'), 1700);
  assert.equal(ctx.S.tables.find((t) => t.id === 'a').x, 1700);
  assert.match(lastingText(lasting.value), /^[SRQ]\d+ è stato cambiato da Marco: la tua modifica non è stata inviata$/);
});

test('several refused at once make one notice, with an unknown name', async () => {
  lose();
  move('a', 1525);
  move('b', 1825);
  await elsewhere('31/12', (d) => (delete d.t.a, delete d.t.b), '');
  await back();
  assert.match(
    lastingText(lasting.value),
    /^[SRQ]\d+ e un altro sono stati eliminati da un altro dispositivo: le tue modifiche non sono state inviate$/,
  );
  assert.equal(ctx.S.tables.length, 0);
});

test('the notice names the evening that is not on screen', async () => {
  await api.put({ name: '24/12', doc: toDoc(ctx.S, () => 'n') });
  lose();
  move('a', 1525);
  await wait();
  await elsewhere('31/12', (d) => (d.t.a.x = 1700));
  down = false;
  await openEvening('24/12');
  await hello();
  await wait(300);
  assert.match(lastingText(lasting.value), /^[SRQ]\d+ nella serata «31\/12» è stato cambiato da Marco: /);
  assert.equal(xOf('31/12', 'a'), 1700);
});

test('deleted while the page was closed, nothing waiting: nothing is recorded any more', async () => {
  closePage();
  server.delete('31/12');
  await startServer(later);
  await wait();
  assert.equal(live.offline, null);
  move('a', 1525);
  await api.put({ name: '31/12', doc: toDoc(ctx.S, () => 'n') });
  await api.ops({ name: '31/12', ops: [{ k: 't', id: 'a', v: table('a', 1900) }] });
  disconnect();
  await startServer(later);
  await wait(300);
  assert.equal(xOf('31/12', 'a'), 1900);
});

test('found deleted at opening: nothing done from then on is recorded, however soon the page dies', async () => {
  closePage();
  // Another tab, closed too, had left its base behind.
  const record = { v: 3, server: 'http://s', name: '31/12', base: toDoc(ctx.S, () => 'n'), ops: [], at: 0 };
  items.set('simSaleServer:pending:gone http://s 31/12', JSON.stringify(record));
  server.delete('31/12');
  const read = api.get;
  const answered = new Promise((done) => {
    api.get = (name) => read(name).finally(done);
  });
  const starting = startServer(later);
  await answered;
  api.get = read;
  await wait();
  move('a', 1525);
  const left = [...items];
  disconnect();
  live.offline = null;
  await starting;
  items.clear();
  left.forEach(([k, v]) => items.set(k, v));
  await api.put({ name: '31/12', doc: record.base });
  await startServer(later);
  await wait(300);
  assert.equal(xOf('31/12', 'a'), 1500);
});

test('deleted, and forgotten which evening was open before it was said: the plan left has the changes', async () => {
  lose();
  move('a', 1525);
  await wait();
  // The page dies while it handles "deleted", after the first thing it writes.
  closePage();
  live.offline = null;
  items.delete('simSaleServer:open');
  items.delete('simSaleServer:shared');
  server.delete('31/12');
  down = false;
  await startServer(later);
  await wait(500);
  assert.match(lastingText(lasting.value), /: le modifiche ora restano su questo\.$/);
  assert.equal(ctx.S.tables.find((t) => t.id === 'a').x, 1525);
  assert.equal(await waitingCount(), 0);
});

test('deleted with changes that the plan on screen does not have: they were not sent', async () => {
  lose();
  move('a', 1525);
  await wait();
  closePage();
  live.offline = null;
  items.delete('simSaleServer:open');
  items.delete('simSaleServer:shared');
  ctx.S.tables.find((t) => t.id === 'a').x = 1500;
  server.delete('31/12');
  down = false;
  await startServer(later);
  await wait(500);
  assert.match(lastingText(lasting.value), /: le tue modifiche non sono state inviate\.$/);
});

test('deleted with an older copy of the same name on screen: the changes were not sent', async () => {
  // The copy does not have the table either, but it is another evening.
  ctx.S.scen['31/12'] = { tables: [table('z', 2000)], res: [], zones: [], savedAt: 1 };
  lose();
  ctx.S.tables.splice(1, 1);
  ctx.refresh();
  await wait();
  await reopenPage();
  await actions.open('31/12');
  server.delete('31/12');
  down = false;
  await retry();
  await hello();
  await wait(500);
  assert.match(lastingText(lasting.value), /: le tue modifiche non sono state inviate\.$/);
});

test('a change made while the evening is being opened again is not lost', async () => {
  const read = api.get;
  let release;
  api.get = (name) => new Promise((done) => (release = () => done(read(name))));
  const connecting = connect(live.config);
  await wait();
  api.get = read;
  move('a', 1525);
  release();
  await connecting;
  await wait(300);
  assert.equal(xOf('31/12', 'a'), 1525);
});

test('started without the server, another evening opened: the screen is left alone', async () => {
  move('a', 1500);
  ctx.S.scen.other = { tables: [table('z', 2000)], res: [], zones: [], savedAt: 1 };
  down = true;
  await reopenPage();
  move('a', 1525);
  await actions.open('other');
  move('z', 2025);
  down = false;
  await retry();
  await hello();
  await wait(300);
  assert.equal(sharing(), false);
  assert.ok(live.api);
  assert.equal(ctx.S.name, 'other');
  assert.deepEqual(
    ctx.S.tables.map((t) => t.id),
    ['z'],
  );
  assert.equal(xOf('31/12', 'a'), 1525);
  assert.deepEqual(Object.keys(server.serate.get('31/12').doc.t), ['a', 'b']);
});

test('started without the server, a saved copy with the same name opened: not recorded as the shared one', async () => {
  ctx.S.scen['31/12'] = { tables: [table('z', 2000)], res: [], zones: [], savedAt: 1 };
  down = true;
  await reopenPage();
  await actions.open('31/12');
  down = false;
  await retry();
  await hello();
  await wait(300);
  assert.equal(sharing(), false);
  assert.deepEqual(Object.keys(server.serate.get('31/12').doc.t), ['a', 'b']);
});

test('what waits is counted, also for other evenings, and dropped on leaving', async () => {
  await api.put({ name: '24/12', doc: toDoc(ctx.S, () => 'n') });
  assert.equal(await waitingCount(), 0);
  lose();
  move('a', 1525);
  move('b', 1825);
  down = false;
  // Only the changes cannot get through.
  const ops = api.ops;
  api.ops = async () => {
    throw Object.assign(new Error('x'), { status: 0 });
  };
  await openEvening('24/12');
  move('a', 1600);
  await wait();
  assert.equal(await waitingCount(), 3);
  await leaveEvening();
  assert.equal(await waitingCount(), 0);
  api.ops = ops;
  await hello();
  await wait(300);
  assert.equal(xOf('31/12', 'a'), 1500);
  assert.equal(xOf('24/12', 'a'), 1500);
});

test('disconnecting drops what waits', async () => {
  lose();
  move('a', 1525);
  await forget();
  assert.deepEqual(
    [...items.keys()].filter((k) => k.startsWith('simSaleServer:pending')),
    [],
  );
});

test('Annulla after their change says so, and the next press goes one step back', async () => {
  const { drop } = await import('../../src/ui/actions/tables.js');
  const drag = (id, x) => {
    const t = ctx.S.tables.find((u) => u.id === id);
    const from = [t.x, t.y];
    t.x = x;
    drop(t, from);
  };
  drag('b', 1825);
  drag('a', 1525);
  await wait();
  /** What the server told every device. */
  const deliver = () =>
    server
      .queue('page')
      .splice(0)
      .forEach((m) => stream.onmessage({ data: JSON.stringify(m) }));
  stream.onmessage({ data: JSON.stringify({ type: 'presence', list: [{ client: 'them', name: 'Marco' }] }) });
  await api.ops({ name: '31/12', client: 'them#1', ops: [{ k: 't', id: 'a', v: table('a', 1700) }] });
  deliver();
  undo();
  assert.equal(ctx.S.tables.find((t) => t.id === 'a').x, 1700);
  assert.match(notice.value, /^[SRQ]\d+ è stato cambiato da Marco: non si può annullare$/);
  assert.equal(ctx.S.tables.find((t) => t.id === 'b').x, 1825);
  notice.value = '';
  undo();
  assert.equal(ctx.S.tables.find((t) => t.id === 'b').x, 1800);
  assert.equal(notice.value, '');
});

test('without the server the others are not shown as present', () => {
  live.people = [{ client: 'them', name: 'Marco', serata: '31/12' }];
  assert.equal(othersOnEvening().length, 1);
  lose();
  assert.equal(othersOnEvening().length, 0);
});

test('Annulla does not blame others for what was changed here', async () => {
  const { drop } = await import('../../src/ui/actions/tables.js');
  const t = ctx.S.tables.find((u) => u.id === 'b');
  const from = [t.x, t.y];
  t.x = 1825;
  drop(t, from);
  await wait();
  // Changed again here by something that "Annulla" does not record.
  move('b', 1850);
  await wait();
  notice.value = '';
  undo();
  assert.equal(ctx.S.tables.find((u) => u.id === 'b').x, 1850);
  assert.equal(notice.value, '');
});

test('work done while the evening is saved under a new name is in the new evening', async () => {
  const put = api.put;
  let release;
  api.put = async (body) => {
    await new Promise((r) => (release = r));
    return put(body);
  };
  const saving = saveEvening('1/1');
  await wait();
  move('a', 1525);
  release();
  await saving;
  await wait();
  assert.equal(ctx.S.name, '1/1');
  assert.equal(ctx.S.tables.find((t) => t.id === 'a').x, 1525);
  assert.equal(xOf('1/1', 'a'), 1525);
  assert.equal(xOf('31/12', 'a'), 1500, 'the evening left behind is as it was');
});

test('work done while a save fails stays on the evening still on screen', async () => {
  let release;
  api.put = async () => {
    await new Promise((r) => (release = r));
    throw Object.assign(new Error('x'), { status: 500 });
  };
  const saving = saveEvening('1/1');
  await wait();
  move('a', 1525);
  release();
  await assert.rejects(saving);
  await wait();
  assert.equal(ctx.S.name, '31/12');
  assert.equal(xOf('31/12', 'a'), 1525);
});

test('a notice that stays is there again after a reload, until it is closed', async () => {
  lose();
  move('a', 1525);
  await elsewhere('31/12', (d) => (d.t.a.x = 1700));
  await back();
  const said = lastingText(lasting.value);
  assert.ok(said);
  closePage();
  lasting.value = [];
  await startServer(later);
  assert.equal(lastingText(lasting.value), said);
  dismiss();
  closePage();
  lasting.value = [];
  await startServer(later);
  assert.equal(lastingText(lasting.value), '');
});

test('a channel that never answers is opened again, waiting longer each time', async (t) => {
  closePage();
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
  await startServer(later);
  const opened = [stream];
  const after = (ms) => {
    t.mock.timers.tick(ms);
    if (opened.at(-1) !== stream) opened.push(stream);
    return opened.length;
  };
  assert.equal(after(4999), 1);
  assert.equal(after(1), 2);
  assert.equal(after(9999), 2);
  assert.equal(after(1), 3);
  stream.onmessage({ data: JSON.stringify({ type: 'hello', list: [] }) });
  assert.equal(after(20000), 3);
  disconnect();
  t.mock.timers.reset();
});

for (const [how, set] of [
  ['the server is unreachable', () => (down = true)],
  ['the server refuses the page', () => (refusing = true)],
  ['the link keeps dropping', () => {}],
]) {
  test(`ten minutes while ${how}: every new try waits`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
    await startServer(later);
    const settle = async () => {
      for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
    };
    await api.put({ name: '24/12', doc: toDoc(ctx.S, () => 'n') });
    await openEvening('24/12');
    await settle();
    set();
    move('a', 1525);
    requests = 0;
    const channels = new Set();
    for (let s = 0; s < 600; s++) {
      channels.add(stream);
      // The browser drops the channel and tries again every few seconds.
      if (s % 3 === 0) {
        if (how === 'the link keeps dropping') stream.onmessage({ data: JSON.stringify({ type: 'hello', list: [] }) });
        stream.onerror();
      }
      t.mock.timers.tick(1000);
      await settle();
    }
    t.diagnostic(`${requests} requests, ${channels.size} channels`);
    assert.ok(requests < 2000, `${requests} requests`);
    assert.ok(channels.size < 200, `${channels.size} channels`);
    down = refusing = false;
    disconnect();
    t.mock.timers.reset();
  });
}

// Undo while sharing takes back, field by field, all that a step carries.
const group = (id, n, more = {}) => ({ id, n, t: '20:30', p: 4, d: 120, r: '', sh: 'A', ...more });
const there = () => server.serate.get('31/12').doc;
/** Another device changes the evening, and this one is told. */
const others = async (ops) => {
  await api.ops({ name: '31/12', client: 'them#1', ops });
  server
    .queue('page')
    .splice(0)
    .forEach((m) => stream.onmessage({ data: JSON.stringify(m) }));
  await wait();
};

test('Annulla takes back the zone added here, not the one of another device', async () => {
  const before = ctx.S.zones;
  rememberZones();
  ctx.S.zones = [...before, [0, 0, 100, 100]];
  ctx.refresh();
  await wait();
  const theirs = [500, 500, 100, 100];
  await others([{ k: 'z', v: [...there().z, theirs] }]);
  undo();
  await wait();
  assert.deepEqual(ctx.S.zones, [...before, theirs]);
  assert.deepEqual(there().z, [...before, theirs]);
});

test('Annulla brings back the party rules with the tables, and nothing of the others', async () => {
  remember(ctx.S.tables, { party: false });
  ctx.S.tables = [...ctx.S.tables, table('n', 2100)];
  ctx.S.p.party = true;
  ctx.refresh();
  await wait();
  await others([{ k: 'm', id: 'doors', v: true }]);
  undo();
  await wait();
  assert.equal(ctx.S.p.party, false);
  assert.equal(ctx.S.p.doors, true);
  assert.deepEqual([there().m.party, there().m.doors, !!there().t.n], [false, true, false]);
});

test('Annulla after a new list brings the old one back beside what changed since, without asking', async () => {
  ctx.S.res = [group(1, 'Rossi'), group(2, 'Verdi')];
  ctx.S.tables[0].p = 1;
  ctx.refresh();
  await wait();
  replace([group(8, 'Neri'), group(9, 'Gialli')]);
  await wait();
  await others([{ k: 'r', id: '7', v: group(7, 'Loro') }]);
  setField(9, 'p', 6);
  await wait();
  assert.equal(undoDrops(), null);
  undo();
  await wait();
  const names = ctx.S.res.map((r) => r.n);
  assert.deepEqual(names.slice(0, 2), ['Rossi', 'Verdi']);
  assert.deepEqual(names.slice(2).sort(), ['Gialli', 'Loro']);
  assert.equal(ctx.S.tables.find((t) => t.id === 'a').p, 1);
  assert.deepEqual(
    there().ro.map((id) => there().r[id].n),
    names,
  );
});

test('opening an evening of the server empties Annulla, also the same one again', async () => {
  for (const name of ['31/12', '24/12']) {
    if (name === '24/12') await api.put({ name, doc: toDoc(ctx.S, () => 'n') });
    rememberZones();
    ctx.S.zones = [...ctx.S.zones, [0, 0, 100, 100]];
    ctx.refresh();
    await wait();
    assert.equal(canUndo.value, true);
    await actions.open(name);
    assert.equal(canUndo.value, false, name);
    assert.equal(undoDrops(), null);
  }
});

test('an arrangement said of the plan is forgotten when the evening is replaced on the server', async () => {
  ctx.autoSplit = [1];
  await api.put({ name: '31/12', doc: toDoc(ctx.S, () => 'n'), client: 'them#1' });
  server
    .queue('page')
    .splice(0)
    .forEach((m) => stream.onmessage({ data: JSON.stringify(m) }));
  await wait();
  assert.deepEqual(ctx.autoSplit, []);
});

test('without the server, undoing the opening of a local evening records the shared one again', async () => {
  closePage();
  live.offline = null;
  down = true;
  ctx.S.scen = { locale: { tables: [], res: [], zones: [], savedAt: 1 } };
  await startServer(later);
  move('a', 1525);
  await wait();
  await actions.open('locale');
  assert.equal(live.offline, null);
  undo();
  assert.equal(ctx.S.name, '31/12');
  assert.equal(live.offline?.name, '31/12');
  move('b', 1825);
  await wait();
  down = false;
  await retry();
  await hello();
  await wait(300);
  assert.deepEqual([xOf('31/12', 'a'), xOf('31/12', 'b')], [1525, 1825]);
});

test('a change of another never heard of: a notice that stays says what to check', async () => {
  await elsewhere('31/12', (d) => (d.t.a.x = 1700));
  move('a', 1525);
  await wait(100);
  assert.match(
    lastingText(lasting.value),
    /^Controlla [SRQ]\d+: la tua modifica può aver coperto quella di un altro dispositivo$/,
  );
});

/** What another device does while connected, heard here at once. */
async function theyDo(ops) {
  await api.ops({ name: '31/12', ops, client: 'other#1' });
  for (const m of server.queue('page').splice(0)) stream.onmessage({ data: JSON.stringify(m) });
}
const CHANGED = 'Serata cambiata, riprova';
const fixed = (x) => ({ ...table('a', x), lock: true });

/**
 * Runs during() at the waits of a calculation that count() picks: the first
 * wait comes before anything is read.
 */
function atWaits(t, count, during) {
  const { setTimeout: real } = globalThis;
  let n = 0;
  t.mock.method(globalThis, 'setTimeout', (fn, ms, ...rest) =>
    real(
      async () => {
        if (!ms && busy.value && count(++n)) await during();
        fn();
      },
      ms,
      ...rest,
    ),
  );
}

for (const [what, arrange] of [['arranging', firstArrange]]) {
  test(`a fixed table moved by another during ${what}: calculated once more from there`, async (t) => {
    await theyDo([{ k: 't', id: 'a', v: fixed(1500) }]);
    atWaits(
      t,
      (n) => n === 2,
      () => theyDo([{ k: 't', id: 'a', v: fixed(1525) }]),
    );
    assert.equal(await arrange(), true);
    await wait();
    assert.equal(notice.value, '');
    assert.equal(busy.value, null);
    if (arrange === firstArrange) assert.equal(xOf('31/12', 'a'), 1525);
  });
}

// Both arrangements go through the same check: the quicker one is enough here.
test('changed again during the second arranging: nothing is applied', async (t) => {
  await theyDo([{ k: 't', id: 'a', v: fixed(1500) }]);
  let x = 1500;
  atWaits(
    t,
    (n) => n > 1,
    () => theyDo([{ k: 't', id: 'a', v: fixed((x += 25)) }]),
  );
  assert.equal(await firstArrange(), false);
  assert.equal(notice.value, CHANGED);
  assert.equal(busy.value, null);
  assert.equal(xOf('31/12', 'a'), x, 'what they did stays');
  assert.equal(ctx.S.tables.find((u) => u.id === 'a').x, x);
  assert.ok(ctx.S.tables.some((u) => u.id === 'b'));
});

test('quick taps on a count are all shared at once, and survive a change of another', async () => {
  const id = add();
  await wait(300);
  setCount(id, 'p', 5);
  setCount(id, 'p', 6);
  const there = () => server.serate.get('31/12').doc.r[String(id)];
  await wait();
  assert.equal(there().p, 6, 'recorded and sent before the plan is calculated again');
  setCount(id, 'p', 7);
  await theyDo([{ k: 'r', id: String(id), v: { ...there(), n: 'Rossi' } }]);
  await wait(300);
  const here = ctx.S.res.find((r) => r.id === id);
  assert.deepEqual([there().p, here.p, here.n], [7, 7, 'Rossi']);
});

/** The server takes its time to give an evening: answer() lets it, or fails it. */
function slow() {
  const { get } = api;
  let answer;
  const gate = new Promise((resolve, reject) => (answer = (error) => (error ? reject(error) : resolve())));
  api.get = async (name) => {
    await gate;
    return get(name);
  };
  return answer;
}
async function loading() {
  await api.put({ name: '24/12', doc: toDoc(ctx.S, () => 'n') });
  server.serate.get('24/12').doc.t.a.x = 1600;
  server.queue('page').length = 0;
  ctx.unplaced = [7];
  ctx.S.res = [{ id: 7, n: 'Rossi', t: '20:00', p: 2, d: 120, r: '', sh: 'A' }];
  ctx.refresh();
  await wait();
  const answer = slow();
  const done = actions.open('24/12');
  await wait();
  return { answer, done };
}
const aX = () => ctx.S.tables.find((t) => t.id === 'a').x;

test('while an evening of the server loads nothing can be changed', async () => {
  const { answer, done } = await loading();
  assert.equal(busy.value.text, 'Apro la serata…');
  moveTo(0, 1650, 800);
  assert.equal(aX(), 1500);
  answer();
  await done;
  assert.equal(busy.value, null);
  assert.equal(ctx.S.name, '24/12');
  assert.equal(aX(), 1600);
});

test('the wait for an evening can be given up', async () => {
  const { answer, done } = await loading();
  busy.value.giveUp();
  await done;
  assert.equal(busy.value, null);
  assert.deepEqual(ctx.unplaced, [7]);
  moveTo(0, 1525, 800);
  ctx.refresh();
  answer();
  await wait(300);
  assert.equal(ctx.S.name, '31/12');
  assert.equal(aX(), 1525);
  assert.equal(xOf('31/12', 'a'), 1525);
  assert.equal(xOf('24/12', 'a'), 1600);
});

test('an evening that cannot be loaded leaves everything as it was', async () => {
  const { answer, done } = await loading();
  answer(Object.assign(new Error('guasto'), { status: 500 }));
  await assert.rejects(done, /guasto/);
  assert.equal(busy.value, null);
  assert.equal(ctx.S.name, '31/12');
  assert.deepEqual(ctx.unplaced, [7]);
});

/** Another saves over the evening, and the page cannot read it. */
async function failedRead() {
  down = true;
  stream.onmessage({ data: JSON.stringify({ type: 'replace', name: '31/12', seq: 9, from: 'other#1' }) });
  await wait();
  assert.equal(connectionNote(), 'Non collegato, invio dopo');
  down = false;
}

test('after a failed read the capsule clears at the next message', async () => {
  await failedRead();
  stream.onmessage({ data: JSON.stringify({ type: 'presence', list: [] }) });
  assert.equal(connectionNote(), '');
});

test('after a failed read the capsule clears when a read goes through', async () => {
  await failedRead();
  await wait(700);
  assert.equal(connectionNote(), '');
});
