import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CONFIG_KEY,
  complete,
  loadConfig,
  newClientId,
  saveConfig,
  serverFromLocation,
  validPin,
} from '../../src/sync/config.js';

const memory = (data = {}) => ({
  data,
  getItem: (k) => data[k] ?? null,
  setItem: (k, v) => (data[k] = v),
});

test('pin and complete config', () => {
  assert.equal(validPin('123456'), true);
  assert.equal(validPin('12345'), false);
  assert.equal(validPin('12345a'), false);
  assert.equal(validPin(undefined), false);
  assert.equal(complete({ server: 'h', name: 'Anna', pin: '123456' }), true);
  assert.equal(complete({ server: 'h', name: '', pin: '123456' }), false);
  assert.equal(complete(null), false);
});

test('client ids are 10 letters or digits', () => {
  assert.match(newClientId(), /^[a-z0-9]{10}$/);
  assert.equal(
    newClientId(() => 0),
    'aaaaaaaaaa',
  );
});

test('server address from the page address', () => {
  assert.equal(
    serverFromLocation({ protocol: 'http:', pathname: '/app', origin: 'http://100.64.0.5' }),
    'http://100.64.0.5',
  );
  assert.equal(serverFromLocation({ protocol: 'http:', pathname: '/', origin: 'http://x' }), '');
  assert.equal(serverFromLocation({ protocol: 'file:', pathname: '/app', origin: 'null' }), '');
  assert.equal(serverFromLocation(undefined), '');
});

test('the Android app config comes first', () => {
  const android = {
    config: () => JSON.stringify({ server: '100.64.0.5', name: 'Anna', device: 'Tablet', pin: '123456' }),
  };
  const c = loadConfig({ android, storage: memory({ [CONFIG_KEY]: '{"name":"Altro"}' }) });
  assert.deepEqual(c, {
    server: '100.64.0.5',
    name: 'Anna',
    device: 'Tablet',
    pin: '123456',
    client: '',
    fromApp: true,
  });
});

test('then what was saved here, then the page address', () => {
  const s = memory();
  saveConfig(s, { server: 'h', name: 'Marco', device: 'Telefono', pin: '654321', client: 'abc', extra: 1 });
  assert.deepEqual(JSON.parse(s.data[CONFIG_KEY]), {
    server: 'h',
    name: 'Marco',
    device: 'Telefono',
    pin: '654321',
    client: 'abc',
  });
  assert.equal(loadConfig({ storage: s, android: { config: () => null } }).name, 'Marco');
  const fromPage = loadConfig({
    storage: memory(),
    location: { protocol: 'https:', pathname: '/app/', origin: 'https://sale.ts.net' },
  });
  assert.deepEqual(fromPage, { server: 'https://sale.ts.net', name: '', device: '', pin: '', client: '' });
});

test('broken saves and broken app answers are ignored', () => {
  assert.equal(loadConfig({ storage: memory({ [CONFIG_KEY]: '{rotto' }) }).server, '');
  assert.equal(loadConfig({ android: { config: () => '{rotto' } }).server, '');
  assert.equal(loadConfig().server, '');
  saveConfig(
    {
      setItem: () => {
        throw new Error('quota');
      },
    },
    {},
  );
});
