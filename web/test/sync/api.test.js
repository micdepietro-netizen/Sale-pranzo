import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DATA_FORMAT,
  OUTDATED_STATUS,
  SERVER_OLD,
  ServerError,
  normalizeBase,
  onOutdated,
  onServerAge,
  serverApi,
} from '../../src/sync/api.js';

/** fetch finto che registra le richieste e risponde come indicato. */
function fakeFetch(reply) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, ...init, body: init.body && JSON.parse(init.body) });
    return reply(url, init);
  };
  return { fn, calls };
}
const json = (status, data) => ({ ok: status < 400, status, json: async () => data });

test('normalizeBase', () => {
  assert.equal(normalizeBase(' 100.64.0.5 '), 'http://100.64.0.5');
  assert.equal(normalizeBase('https://x.ts.net/'), 'https://x.ts.net');
  assert.equal(normalizeBase(''), '');
  assert.equal(normalizeBase(undefined), '');
});

test('requests carry the code and JSON', async () => {
  const answer = { ok: true, seq: 4, doc: {} };
  const f = fakeFetch(() => json(200, answer));
  const api = serverApi('100.64.0.5/', '123456', f.fn);
  assert.equal(api.base, 'http://100.64.0.5');
  assert.deepEqual(await api.ops({ name: 'a', ops: [] }), answer);
  await api.get('31/12 sera');
  await api.remove('x');
  await api.list();
  await api.ping();
  await api.auth();
  await api.put({ name: 'n' });
  await api.presence({ client: 'c' });
  await api.update();
  await api.askUpdate('check');
  assert.deepEqual(
    f.calls.map((c) => [c.method, c.url.replace('http://100.64.0.5', '')]),
    [
      ['POST', '/api/ops'],
      ['GET', '/api/serata?name=31%2F12%20sera'],
      ['DELETE', '/api/serata?name=x'],
      ['GET', '/api/list'],
      ['GET', '/api/ping'],
      ['POST', '/api/auth'],
      ['POST', '/api/serata'],
      ['POST', '/api/presence'],
      ['GET', '/api/update'],
      ['POST', '/api/update'],
    ],
  );
  assert.deepEqual(f.calls[9].body, { action: 'check' });
  assert.ok(
    f.calls.every((c) => c.signal instanceof AbortSignal),
    'every request has a time limit',
  );
  assert.equal(f.calls[0].headers['x-pin'], '123456');
  assert.deepEqual(f.calls[5].body, { pin: '123456' });
  assert.equal(f.calls[1].body, undefined);
  assert.equal(api.eventsUrl('a b'), 'http://100.64.0.5/api/events?client=a%20b&pin=123456&format=2');
});

test('errors: server message, status, or unreachable', async () => {
  const api = serverApi('h', '1', async (url) => {
    if (url.endsWith('/api/list')) return json(401, { error: 'Codice di accesso sbagliato.' });
    if (url.endsWith('/api/ping'))
      return { ok: false, status: 502, json: async () => Promise.reject(new Error('html')) };
    throw new TypeError('fetch failed');
  });
  await assert.rejects(
    api.list(),
    (e) => e instanceof ServerError && e.status === 401 && e.message === 'Codice di accesso sbagliato.',
  );
  await assert.rejects(api.ping(), { status: 502, message: 'Errore 502 dal server.' });
  await assert.rejects(api.auth(), { status: 0, message: 'Server non raggiungibile.' });
});

test('the default fetch is the global one', async () => {
  const saved = globalThis.fetch;
  globalThis.fetch = async () => json(200, { ok: true });
  try {
    assert.deepEqual(await serverApi('h', '1').ping(), { ok: true });
  } finally {
    globalThis.fetch = saved;
  }
});

test('a request not answered in time is given up', async () => {
  let aborted;
  const api = serverApi(
    'x',
    '1',
    (url, { signal }) =>
      new Promise((resolve, reject) =>
        signal.addEventListener('abort', () => {
          aborted = true;
          reject(new Error('aborted'));
        }),
      ),
    5,
  );
  for (const call of [() => api.ops({}), () => api.get('a'), () => api.put({})]) {
    aborted = false;
    await assert.rejects(call(), (e) => e instanceof ServerError && e.status === 0);
    assert.ok(aborted);
  }
});

test('every request names the data format of the page', async () => {
  const f = fakeFetch(() => json(200, {}));
  const api = serverApi('100.64.0.5', '123456', f.fn);
  await api.ping();
  await api.auth();
  await api.ops({ name: 'a', ops: [] });
  assert.equal(DATA_FORMAT, 2);
  assert.deepEqual(
    f.calls.map((c) => c.headers['x-format']),
    [undefined, '2', '2'],
  );
  assert.equal(new URL(api.eventsUrl('a b')).searchParams.get('format'), '2');
});

test('a 426 is told to whoever listens, and is still an error of the request', async () => {
  const f = fakeFetch((url) => json(url.endsWith('list') ? 426 : 404, { error: 'vecchia' }));
  const api = serverApi('100.64.0.5', '123456', f.fn);
  const heard = [];
  // Refused before anybody listens: told as soon as someone does.
  await assert.rejects(api.list(), { status: OUTDATED_STATUS, message: 'vecchia' });
  const stop = onOutdated(() => heard.push('outdated'));
  assert.equal(heard.length, 1);
  await assert.rejects(api.list(), ServerError);
  await assert.rejects(api.get('x'), { status: 404 });
  assert.equal(heard.length, 2);
  stop();
  await assert.rejects(api.list(), ServerError);
  assert.equal(heard.length, 2);
});

test('the ping names no format, as an older server would not let it through from the copy', async () => {
  const f = fakeFetch(() => json(200, {}));
  await serverApi('100.64.0.5', '123456', f.fn).ping();
  assert.equal('x-format' in f.calls[0].headers, false);
});

test('a blocked request with a ping of an older server says that the server is to be updated', async () => {
  let format = 1;
  const fn = async (url) => {
    if (url.endsWith('/api/ping')) return json(200, { app: 'sale-pranzo', format });
    if (format === DATA_FORMAT) return json(200, {});
    throw new TypeError('blocked by CORS');
  };
  const api = serverApi('100.64.0.5', '123456', fn);
  const heard = [];
  const stop = onServerAge((older) => heard.push(older));
  await assert.rejects(api.list(), { status: 0, message: SERVER_OLD });
  format = DATA_FORMAT;
  await api.list();
  assert.deepEqual(heard, [true, false]);
  stop();
});

test('with the server down a blocked request is still a server that does not answer', async () => {
  const api = serverApi('100.64.0.5', '123456', async () => {
    throw new TypeError('no route');
  });
  await assert.rejects(api.list(), { status: 0, message: 'Server non raggiungibile.' });
});

test('current() stops at a server older than this page, which may well answer', async () => {
  const sent = [];
  let format = 1;
  const fn = async (url) => {
    sent.push(new URL(url).pathname);
    return json(200, { app: 'sale-pranzo', format });
  };
  const api = serverApi('100.64.0.5', '123456', fn);
  await assert.rejects(api.current(), { status: 0, message: SERVER_OLD });
  format = DATA_FORMAT;
  await api.current();
  assert.deepEqual(sent, ['/api/ping', '/api/ping']);
});

test('after a doubt nothing is sent before the ping has said the server is current', async () => {
  const sent = [];
  let format = 1;
  const fn = async (url) => {
    sent.push(new URL(url).pathname);
    return json(200, { app: 'sale-pranzo', format });
  };
  const api = serverApi('100.64.0.5', '123456', fn);
  api.doubt();
  const both = [api.ops({ name: 'a', ops: [] }), api.presence({})];
  for (const one of both) await assert.rejects(one, { status: 0, message: SERVER_OLD });
  assert.deepEqual(sent, ['/api/ping']);
  format = DATA_FORMAT;
  sent.length = 0;
  await api.ops({ name: 'a', ops: [] });
  await api.list();
  assert.deepEqual(sent, ['/api/ping', '/api/ops', '/api/list']);
});

test('an older server can be asked to update, and reading it does not clear that it is older', async () => {
  const sent = [];
  const fn = async (url) => {
    sent.push(new URL(url).pathname);
    return json(200, { app: 'sale-pranzo' });
  };
  const api = serverApi('100.64.0.5', '123456', fn);
  const heard = [];
  api.doubt();
  await assert.rejects(api.ops({ name: 'a', ops: [] }), { message: SERVER_OLD });
  const stop = onServerAge((older) => heard.push(older));
  await api.list();
  await api.askUpdate('install');
  assert.deepEqual(sent, ['/api/ping', '/api/list', '/api/update']);
  assert.deepEqual(heard, [true]);
  stop();
});

test('an answer without the evening in it is an error, not an empty evening', async () => {
  for (const data of [{}, { name: 'A', seq: 3 }, { name: 'A', seq: 3, doc: null }]) {
    const api = serverApi('h', '1', async () => json(200, data));
    await assert.rejects(api.get('A'), { status: 502 });
  }
  const whole = { name: 'A', seq: 3, doc: { t: {}, r: {} } };
  assert.deepEqual(await serverApi('h', '1', async () => json(200, whole)).get('A'), whole);
});

test('a refusal carries the seconds to wait, when the server says them', async () => {
  const refuse = (headers) => serverApi('h', '1', async () => ({ ...json(429, { error: 'presto' }), headers }));
  const after = (value) => refuse(new Headers(value === null ? {} : { 'retry-after': value }));
  await assert.rejects(after('42').askUpdate('check'), { status: 429, retryAfter: 42 });
  for (const value of [null, 'domani'])
    await assert.rejects(after(value).askUpdate('check'), (e) => e.status === 429 && e.retryAfter === undefined);
});
