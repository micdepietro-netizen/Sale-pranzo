// What the page works out about shared editing: undo, ids, the line of the capsule.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { sharedId } from '../../src/ui/live/ids.js';
import { connectionNote, live, statusText } from '../../src/ui/live/state.js';
import { revert, tableChanges } from '../../src/ui/live/undo.js';

const table = (id, x, more = {}) => ({ id, x, y: 0, k: 2, ...more });
const changes = (before, ops) => tableChanges({ t: Object.fromEntries(before.map((t) => [t.id, t])) }, ops);
const set = (t) => ({ k: 't', id: t.id, v: t });
const del = (id) => ({ k: 't', id, v: null });

test('undo takes back only what the step changed', () => {
  const step = changes([table('a', 0), table('b', 0)], [set(table('a', 50)), { k: 'z', v: [] }]);
  const now = [table('a', 50), table('b', 70), table('c', 1)];
  assert.deepEqual(revert(now, step), [table('a', 0), table('b', 70), table('c', 1)]);
});

test('undo does not bring back a table deleted later, nor moves one moved later', () => {
  const step = changes([table('a', 0), table('b', 0)], [set(table('a', 50)), set(table('b', 50))]);
  assert.deepEqual(revert([table('b', 90)], step), [table('b', 90)]);
});

test('undo keeps what others changed on the same table', () => {
  const step = changes([table('a', 0)], [set(table('a', 50))]);
  assert.deepEqual(revert([table('a', 50, { k: 3 })], step), [table('a', 0, { k: 3 })]);
});

test('undo of an added and of a deleted table', () => {
  const step = changes([table('a', 0)], [del('a'), set(table('n', 5)), set(table('m', 5))]);
  assert.deepEqual(revert([table('n', 5), table('m', 8)], step), [table('m', 8), table('a', 0)]);
});

test('undo of a step that gave a table a group, which the others then moved', () => {
  const step = changes([table('a', 0, { p: null })], [set(table('a', 0, { p: 4, pp: 2 }))]);
  assert.deepEqual(revert([table('a', 30, { p: 4, pp: 2 })], step), [table('a', 30, { p: null })]);
});

test('200 ids in a row are all different safe integers', () => {
  const ids = Array.from({ length: 200 }, () => sharedId(1_800_000_000_000, () => 0.999));
  assert.equal(new Set(ids).size, 200);
  assert.ok(ids.every(Number.isSafeInteger));
});

afterEach(() => {
  Object.assign(live, { config: null, api: null, connected: false, lost: false, message: '' });
  delete globalThis.location;
});

test('the line of the capsule: lost connection first, then the copy of the app', () => {
  assert.equal(connectionNote(), '');
  live.config = { fromApp: true };
  globalThis.location = { protocol: 'file:' };
  assert.equal(connectionNote(), 'In uso la copia dell’app');
  live.lost = true;
  assert.equal(connectionNote(), 'Non collegato, invio dopo');
});

test('the state of the connection in words', () => {
  assert.equal(statusText(), 'Non collegato: la pianta e le serate restano su questo dispositivo.');
  live.api = {};
  assert.equal(statusText(), 'Collegamento al server in corso…');
  live.connected = true;
  assert.equal(statusText(), 'collegato');
  live.message = 'Server non raggiungibile: le modifiche partiranno appena torna.';
  assert.equal(statusText(), live.message);
});
