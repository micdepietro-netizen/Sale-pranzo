// Times kept by an older version: read as pasted ones, and one that cannot be
// read disturbs nobody.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sortReservations } from '../../src/reservations/model.js';
import { simulate } from '../../src/sim/evening.js';
import { DEFAULT_SIM, initialState } from '../../src/state/defaults.js';
import { isChanged, loadEvening } from '../../src/state/evenings.js';
import { restore } from '../../src/state/restore.js';
import { analyze } from '../../src/checks/analyze.js';
import { buildFloor } from '../../src/plan/floor.js';
import { bookingState, groupByTime } from '../../src/ui/actions/bookings.js';

const res = (id, t, o) => ({ id, n: 'N' + id, t, p: 4, d: 120, r: '', sh: 'A', ...o });
const table = (p) => ({ x: 1700, y: 1000, sh: 'I', k: 2, a: 0, rot: 0, mir: 0, h: [1, 1], in: 1, p });
const times = (list) => list.map((r) => r.t);

const WRITTEN = ['20h30', '20.30', '2030', ' 21 ', 'alle otto', '25:00', ''];
const READ = ['20:30', '20:30', '20:30', '21:00', 'alle otto', '25:00', ''];

test('a restored state has its times as HH:MM, and keeps what cannot be read', () => {
  const s = restore({ tables: [], res: WRITTEN.map((t, i) => res(i + 1, t)) });
  assert.deepEqual(times(s.res), READ);
});

test('an opened evening too, and it is not changed by that', () => {
  const s = initialState();
  s.scen.A = { tables: [], res: WRITTEN.map((t, i) => res(i + 1, t)), zones: [], savedAt: 1 };
  loadEvening(s, 'A');
  Object.assign(s, { name: 'A', opened: 'A' });
  assert.deepEqual(times(s.res), READ);
  assert.equal(isChanged(s), false);
});

function evening(list, tables = [table(null)]) {
  const p = initialState().p;
  const A = analyze(tables, { p, floor: buildFloor(p), zones: [], resById: () => undefined });
  return simulate(tables, A, list, DEFAULT_SIM);
}

test('a time that cannot be read leaves only its group without a result', () => {
  const good = [res(2, '20:00'), res(3, '22:15')];
  for (const bad of ['alle otto', '25:00', '']) {
    const alone = evening(good);
    const out = evening([res(1, bad), ...good]).out;
    assert.equal(out[0], null, bad);
    assert.deepEqual(out.slice(1), alone.out, bad);
  }
  // Its table is not kept for it.
  const own = evening([res(1, 'x'), res(2, '20:00')], [table(1)]);
  assert.equal(own.out[1].s, 20 * 60);
});

test('a time not yet written as HH:MM is read by the simulation too', () => {
  assert.equal(evening([res(1, '20h30')]).out[0].s, 20 * 60 + 30);
});

test('it is last by time, and its row says so instead of a made-up time', () => {
  const list = [res(1, '25:00'), res(2, '21:00'), res(3, 'boh'), res(4, '20:00')];
  assert.deepEqual(times(groupByTime(list, 19 * 60).flatMap((g) => g.list)), ['20:00', '21:00', '25:00', 'boh']);
  assert.deepEqual(times(sortReservations([...list], 'ora')).slice(0, 2), ['20:00', '21:00']);
  const ctx = { S: { tables: [] }, A: { g: [] }, SIM: { open: 1155, out: [null] }, unplaced: [] };
  assert.equal(bookingState(res(1, '25:00', { r: 'S' }), 0, ctx).note, 'orario non valido, Saletta');
  assert.equal(bookingState(res(1, 'boh'), 0, { ...ctx, unplaced: [1] }).note, 'senza tavolo, orario non valido');
});
