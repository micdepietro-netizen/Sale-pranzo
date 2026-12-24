import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkFields, cleanFields, explain, verify } from '../../src/setup/form.js';

const ok = { device: 'Tablet sala', name: 'Anna', server: '100.64.0.5', pin: '123456' };
const json = (status, data) => ({ ok: status < 400, status, json: async () => data });

test('a complete form has no errors', () => {
  assert.deepEqual(checkFields(ok), {});
  assert.deepEqual(checkFields({ ...ok, pin: ' 123456 ' }), {});
});

test('each missing or wrong field says what to do', () => {
  assert.deepEqual(Object.keys(checkFields({})), ['device', 'name', 'server', 'pin']);
  assert.match(checkFields({ ...ok, device: '  ' }).device, /Tablet sala/);
  assert.match(checkFields({ ...ok, server: '100.64 .0.5' }).server, /spazi/);
  assert.match(checkFields({ ...ok, pin: '12345' }).pin, /6 cifre/);
  assert.match(checkFields({ ...ok, pin: 'abcdef' }).pin, /6 cifre/);
});

test('cleanFields trims and completes the address', () => {
  assert.deepEqual(cleanFields({ device: ' T ', name: ' A ', server: '100.64.0.5/', pin: ' 123456' }), {
    device: 'T',
    name: 'A',
    server: 'http://100.64.0.5',
    pin: '123456',
  });
  assert.deepEqual(cleanFields({}), { device: '', name: '', server: '', pin: '' });
});

test('server errors explained for the person setting up', () => {
  assert.match(explain({ status: 0 }), /Tailscale sia attivo/);
  assert.match(explain(null), /non risponde/);
  assert.match(explain({ status: 401, message: 'x' }), /Codice sbagliato/);
  assert.equal(
    explain({ status: 429, message: 'Troppi tentativi sbagliati: riprova tra 15 minuti.' }),
    'Troppi tentativi sbagliati: riprova tra 15 minuti.',
  );
});

test('verify: right server and code', async () => {
  const seen = [];
  const fetchFn = async (url, init) => {
    seen.push([init.method, url]);
    return url.endsWith('/api/ping') ? json(200, { ok: true, app: 'sale-pranzo', format: 2 }) : json(200, { ok: true });
  };
  assert.equal(await verify(cleanFields(ok), fetchFn), '');
  assert.deepEqual(seen, [
    ['GET', 'http://100.64.0.5/api/ping'],
    ['POST', 'http://100.64.0.5/api/auth'],
  ]);
});

test('verify: another program, wrong code, nobody answering', async () => {
  const other = async () => json(200, { hello: 'world' });
  assert.match(await verify(cleanFields(ok), other), /un altro programma/);
  const wrong = async (url) =>
    url.endsWith('/api/ping') ? json(200, { app: 'sale-pranzo', format: 2 }) : json(401, { error: 'no' });
  assert.match(await verify(cleanFields(ok), wrong), /Codice sbagliato/);
  const down = async () => {
    throw new TypeError('fetch failed');
  };
  assert.match(await verify(cleanFields(ok), down), /non risponde/);
});

test('verify: a server not updated yet is said, and the code is not sent to it', async () => {
  const urls = [];
  const fn = async (url) => {
    urls.push(url);
    return json(200, { ok: true, app: 'sale-pranzo', version: '3.0.1' });
  };
  const fields = { device: 'T', name: 'A', server: '100.64.0.5', pin: '123456' };
  assert.match(await verify(fields, fn), /^Il server è da aggiornare/);
  assert.equal(urls.length, 1);
});
