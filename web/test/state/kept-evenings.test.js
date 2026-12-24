// What an evening keeps of the date, the limits, the settings and the times.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VERSION, initialState } from '../../src/state/defaults.js';
import { fingerprint, isChanged, isUnsaved, loadEvening, saveEvening } from '../../src/state/evenings.js';
import { restore, snapshot } from '../../src/state/restore.js';

const table = () => ({ x: 100, y: 200, k: 1, h: [1, 1], p: null });
const fresh = () => ({ ...initialState(), tables: [table()] });
const opened = (s, name) => {
  loadEvening(s, name);
  s.name = s.opened = name;
  return s;
};

test('date, limits, settings and times are saved and come back', () => {
  const s = fresh();
  Object.assign(s.sim, { date: '2026-12-31', stock: 30, maxMoves: 2, order: 'SRQ', reset: 15, open: '19:00' });
  Object.assign(s.p, { chair: 50, seat: 60, comfort: 'comodo', rows: false, frow: 50 });
  Object.assign(s.tables[0], { s: 1200, e: 1400, done: true });
  Object.assign(s.res[0], { arr: 1235, left: 1390 });
  saveEvening(s, 'a', 1);
  const t = fresh();
  t.scen = s.scen;
  t.p.dims = false;
  opened(t, 'a');
  assert.deepEqual(
    [t.sim.date, t.sim.stock, t.sim.maxMoves, t.sim.order, t.sim.reset, t.sim.open],
    ['2026-12-31', 30, 2, 'SRQ', 15, '19:00'],
  );
  assert.deepEqual([t.p.chair, t.p.seat, t.p.comfort, t.p.rows, t.p.frow], [50, 60, 'comodo', false, 50]);
  assert.equal(t.p.dims, false, 'what only changes the drawing stays of the device');
  const [{ s: from, e: to, done }] = t.tables;
  assert.deepEqual([from, to, done, t.res[0].arr, t.res[0].left], [1200, 1400, true, 1235, 1390]);
  assert.equal(isChanged(t), false);
  for (const change of [
    () => (t.sim.date = '2027-01-01'),
    () => delete t.sim.date,
    () => delete t.sim.stock,
    () => (t.sim.maxMoves = 4),
    () => (t.p.seat = 45),
    () => (t.sim.reset = 20),
    () => delete t.tables[0].e,
    () => delete t.tables[0].done,
    () => delete t.res[0].left,
  ]) {
    opened(t, 'a');
    change();
    assert.equal(isChanged(t), true, String(change));
  }
});

test('an evening saved without a date has none; a number of tables it does not say stays', () => {
  const s = fresh();
  saveEvening(s, 'a', 1);
  Object.assign(s.sim, { date: '2026-12-31', stock: 30 });
  opened(s, 'a');
  assert.deepEqual(['date' in s.sim, s.sim.stock], [false, 30]);
  assert.equal(isChanged(s), false);
  s.sim.date = '2027-01-01';
  assert.equal(isChanged(s), true);
});

/** As saved before evenings had the entries. */
function oldEvening(s, name) {
  const { tables, res, zones } = structuredClone(s);
  s.scen[name] = { tables, res, zones, doors: false, party: false, merge: false, savedAt: 1 };
}

test('an evening saved before them does not look changed and touches no setting', () => {
  const s = fresh();
  oldEvening(s, 'a');
  Object.assign(s.p, { chair: 55, rows: false });
  Object.assign(s.sim, { stock: 25, order: 'RQS', date: '2026-12-31' });
  assert.equal(isUnsaved({ ...s, sim: { ...s.sim, date: undefined } }), false);
  opened(s, 'a');
  assert.deepEqual([s.p.chair, s.p.rows, s.sim.stock, s.sim.order], [55, false, 25, 'RQS']);
  assert.equal('date' in s.sim, false, 'the date on screen was of another evening');
  assert.equal(isChanged(s), false);
  assert.equal(isUnsaved(s), false);
  s.sim.date = '2027-01-01';
  assert.equal(isChanged(s), true, 'a date given now would be lost');
  saveEvening(s, 'a', 2);
  assert.deepEqual([s.scen.a.chair, s.scen.a.stock, isChanged(s)], [55, 25, false], 'the first save writes them');
});

test('what was noted to tell an untouched plan holds after the update', () => {
  const s = fresh();
  const old = JSON.stringify(JSON.parse(fingerprint(s)).slice(0, 6));
  Object.assign(s, { ver: 6, fresh: old, unarranged: old });
  s.sim.reset = 10;
  const after = restore(JSON.parse(JSON.stringify(snapshot(s, 'plan'))));
  assert.equal(isUnsaved(after), false);
  assert.equal(after.unarranged, fingerprint(after));
});

test('twenty minutes between two groups: 10 is converted once', () => {
  const old = (reset, ver = 6) => restore({ ver, tables: [], res: [], p: {}, sim: { reset } }).sim.reset;
  assert.deepEqual([old(10), old('10'), old(15), old(0), old(10, VERSION)], [20, 20, 15, 0, 10]);
  assert.equal(initialState().sim.reset, 20);
  assert.equal(restore({ tables: [], res: [] }).sim.reset, 20);
  const chosen = restore({ tables: [], res: [] });
  chosen.sim.reset = 10;
  assert.equal(restore(JSON.parse(JSON.stringify(snapshot(chosen, 'plan')))).sim.reset, 10);
});

test('a saved state with bad values is read without them', () => {
  const s = restore({
    ver: VERSION,
    tables: [{ x: 0, y: 0, s: 'x' }],
    res: [{ id: 1, t: '20:00', arr: 99999 }],
    sim: { date: '2026-13-01', stock: -3, maxMoves: 'x' },
  });
  assert.deepEqual(['date' in s.sim, 'stock' in s.sim, s.sim.maxMoves], [false, false, 4]);
  assert.deepEqual(['s' in s.tables[0], 'arr' in s.res[0]], [false, false]);
});
