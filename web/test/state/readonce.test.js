// Values from before are converted once and bad ones are not let in.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initialState } from '../../src/state/defaults.js';
import { cleanReservation } from '../../src/state/entries.js';
import { loadEvening } from '../../src/state/evenings.js';
import { restore, snapshot } from '../../src/state/restore.js';

const stored = (s) => JSON.parse(JSON.stringify(snapshot(s, 'plan')));
const saved = (ver, more = {}) => ({ ...stored(initialState()), ver, ...more });

test('a 10 chosen after the conversion stays, also after the old page wrote the state back', () => {
  const s = restore(saved(6, { sim: { reset: 10 } }));
  assert.equal(s.sim.reset, 20);
  s.sim.reset = 10;
  // 3.0.1 keeps what it does not know in sim and writes its own version.
  assert.equal(restore({ ...stored(s), ver: 6 }).sim.reset, 10);
  const never = restore(saved(6, { sim: { reset: 15 } }));
  never.sim.reset = 10;
  assert.equal(restore({ ...stored(never), ver: 6 }).sim.reset, 10);
  assert.equal(restore({ ...stored(restore(null)), ver: 6, sim: restore(null).sim }).sim.reset, 20);
});

test('every entry of a saved state is checked: a bad one is the initial value again', () => {
  const from = saved(7, {
    p: { chair: -3, seat: 'x', comfort: 'huge', rows: 'no', frow: 50 },
    sim: {
      reset: 9999,
      order: 'QQQ',
      open: 'soon',
      last: '22:00',
      close: null,
      maxMoves: -1,
      stock: 'a',
      date: '2026-02-30',
    },
  });
  const { p, sim } = restore(from);
  assert.deepEqual([p.chair, p.seat, p.comfort, p.rows, p.frow], [45, 45, 'compatto', true, 50]);
  assert.deepEqual([sim.reset, sim.order, sim.open, sim.last, sim.close], [20, 'QRS', '19:30', '22:00', '23:30']);
  assert.deepEqual([sim.maxMoves, 'stock' in sim, 'date' in sim], [4, false, false]);
});

test('malformed notes of an untouched plan do not stop the start', () => {
  for (const bad of ['{', 'null', '7', '{}', 12, {}]) {
    const s = restore(saved(6, { fresh: bad, unarranged: bad }));
    assert.deepEqual([s.fresh, s.unarranged], [undefined, undefined], String(bad));
  }
});

test('the tables of a saved evening are completed and checked when opened', () => {
  const s = initialState();
  s.scen.a = { tables: [{ x: 1, y: 2, v: 1, s: 'x', done: true }], res: [], zones: [] };
  loadEvening(s, 'a');
  assert.deepEqual(s.tables, [{ x: 1, y: 2, k: 1, h: [1, 1], rot: 1, sh: 'I', a: 0, mir: 0, in: 1 }]);
});

test('a departure before the arrival counts as missing', () => {
  assert.deepEqual(cleanReservation({ arr: 1500, left: 1450 }), { arr: 1500 });
  assert.deepEqual(cleanReservation({ arr: 1500, left: 1500 }), { arr: 1500, left: 1500 });
  assert.deepEqual(cleanReservation({ left: 1450 }), { left: 1450 });
});
