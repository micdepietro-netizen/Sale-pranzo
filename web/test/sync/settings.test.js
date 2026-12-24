// The shared settings: values, and evenings saved before they had them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initialState } from '../../src/state/defaults.js';
import { applyView } from '../../src/sync/apply.js';
import { emptyDoc, toDoc } from '../../src/sync/doc.js';
import { overwritten, reconcile } from '../../src/sync/merge.js';
import { Session } from '../../src/sync/session.js';
import { outgoing } from '../../src/sync/settings.js';

const screen = (sim = {}, p = {}) => {
  const s = { ...initialState(), tables: [], res: [] };
  Object.assign(s.sim, sim);
  Object.assign(s.p, p);
  return s;
};
const mOf = (s) => toDoc(s, () => 'x').m;
/** The settings of an evening saved before it had the entries. */
const OLD = { doors: false, party: false, merge: false };
const view = (m, more = {}) => ({ ...emptyDoc(), m, ...more });
const touching = () => ({ t: new Set(), r: new Set(), ro: false, z: false, m: true });

test('the settings are shared with their values, a missing limit left out', () => {
  const m = mOf(screen({ stock: 30, date: '2026-12-31' }));
  assert.deepEqual([m.doors, m.stock, m.date, m.chair, m.rows, m.order], [false, 30, '2026-12-31', 45, true, 'QRS']);
  assert.deepEqual(['stock' in mOf(screen()), 'date' in mOf(screen()), 'dims' in m], [false, false, false]);
});

test('an evening saved before them says nothing: the values here stay', () => {
  const s = screen({ stock: 30, date: '2026-12-31', reset: 15 }, { chair: 50 });
  s.name = s.sim.sharedAs = 'a';
  applyView(s, view(OLD, { was: mOf(s) }), null);
  assert.deepEqual([s.sim.stock, s.sim.date, s.sim.reset, s.p.chair], [30, '2026-12-31', 15, 50]);
  // Also when the same evening is opened again.
  applyView(s, view(OLD), null);
  assert.deepEqual([s.sim.stock, s.sim.date], [30, '2026-12-31']);
});

test('another evening opened: its settings, the ones here where it says nothing, never a date', () => {
  const s = screen({ stock: 30, date: '2026-12-31' }, { chair: 50 });
  s.sim.sharedAs = 'a';
  s.name = 'b';
  applyView(s, view(OLD), null);
  assert.deepEqual([s.sim.stock, s.p.chair, 'date' in s.sim], [30, 50, false]);
  applyView(s, view(mOf(screen({}, { chair: 55 }))), null);
  assert.deepEqual([s.p.chair, 'stock' in s.sim], [55, false], 'an evening with no limit');
});

test('a limit that another device removed, or never set, is removed here', () => {
  const s = screen({ stock: 30 });
  applyView(s, view(mOf(screen()), { was: mOf(s) }), touching());
  assert.equal('stock' in s.sim, false);
});

test('what was changed here and not yet told is not written over by others', () => {
  const s = screen();
  const was = mOf(s);
  s.p.comfort = 'comodo';
  s.sim.stock = 12;
  applyView(s, view({ ...was, seat: 60 }, { was }), touching());
  assert.deepEqual([s.p.comfort, s.p.seat, s.sim.stock], ['comodo', 60, 12]);
});

test('bad values of the server are not written', () => {
  const s = screen({ stock: 30 });
  applyView(s, view({ ...mOf(s), stock: -1, chair: 'x', date: 'soon', reset: 9999 }), null);
  assert.deepEqual([s.sim.stock, s.p.chair, s.sim.date, s.sim.reset], [30, 45, undefined, 20]);
  const d = { ...view(mOf(s)), t: { a: { id: 'a', s: 'x' } }, r: { 1: { id: 1, arr: -4 } }, ro: ['1'] };
  applyView(s, d, null);
  assert.deepEqual([s.tables, s.res], [[{ id: 'a' }], [{ id: 1 }]]);
});

test('missing settings are written with what a person does, not by opening', () => {
  const mine = mOf(screen({ stock: 30 }));
  const quiet = outgoing(OLD, mine, mine, false);
  assert.deepEqual([quiet.m, quiet.fill], [OLD, true]);
  const acting = outgoing(OLD, mine, mine, true);
  assert.deepEqual([acting.m, acting.fill], [mine, true]);
  const changed = outgoing(OLD, { ...mine, chair: 50 }, mine, false);
  assert.deepEqual([changed.m.chair, changed.m.stock, changed.was.chair, changed.fill], [50, 30, 45, false]);
});

const change = (w, v, more = {}) => ({ k: 'm', w, v, ...more });
const at = (m) => ({ ...emptyDoc(), m });
/** Written with a change of something else: no setting was chosen. */
const fillOf = (m) => change(m, m, { f: true, fill: true });

test('a change made on an evening saved before them goes on it', () => {
  const was = mOf(screen({ stock: 30 }));
  const { ops, conflicts } = reconcile(at(OLD), [change(was, { ...was, chair: 50 })]);
  assert.deepEqual([conflicts, ops[0].v], [[], { ...was, chair: 50 }]);
});

test('two devices writing the settings of an old evening: the first stay, with no notice', () => {
  const first = mOf(screen({ stock: 30 }, { chair: 50 }));
  const second = mOf(screen({}, { seat: 60 }));
  // The second had not sent yet: what the first wrote stays.
  assert.deepEqual(reconcile(at(first), [fillOf(second)]).ops, []);
  // It had, and its values landed on the first ones: they are put back.
  const { back } = overwritten(at(first), [fillOf(second)]);
  assert.deepEqual([back.length, back[0].v, back[0].f], [1, first, true]);
});

test('the same setting changed on two devices: the one there stays, and is said', () => {
  const was = mOf(screen({ stock: 30 }));
  const { ops, conflicts } = reconcile(at({ ...was, chair: 60 }), [change(was, { ...was, chair: 50 })]);
  assert.deepEqual([ops, conflicts.map((c) => c.k)], [[], ['m']]);
  const gone = reconcile(at(mOf(screen())), [change(was, { ...was, stock: 20 })]);
  assert.equal(gone.conflicts.length, 1, 'the limit was removed meanwhile');
});

test('a limit removed here is removed there, and settings changed elsewhere stay', () => {
  const was = mOf(screen({ stock: 30 }));
  const mine = { ...was };
  delete mine.stock;
  const { ops } = reconcile(at({ ...was, seat: 60 }), [change(was, mine)]);
  assert.deepEqual([ops[0].v.seat, 'stock' in ops[0].v], [60, false]);
});

test('the two times of a table go together, apart from its place', () => {
  const t = { id: 'a', x: 0, y: 0, s: 1200, e: 1300 };
  const at = (theirs, mine) => reconcile({ ...emptyDoc(), t: { a: theirs } }, [{ k: 't', id: 'a', w: t, v: mine }]);
  const retimed = at({ ...t, e: 1400 }, { ...t, s: 1250 });
  assert.deepEqual([retimed.ops, retimed.conflicts.length], [[], 1]);
  const moved = at({ ...t, x: 50 }, { ...t, e: 1400 });
  assert.deepEqual([moved.ops[0].v, moved.conflicts], [{ ...t, x: 50, e: 1400 }, []]);
});

test('a move carried out for a time that another changed is not sent', () => {
  const t = { id: 'a', x: 0, y: 0, s: 1200 };
  const send = (theirs, mine) => reconcile({ ...emptyDoc(), t: { a: theirs } }, [{ k: 't', id: 'a', w: t, v: mine }]);
  const late = send({ ...t, s: 1260 }, { ...t, done: true });
  assert.deepEqual([late.ops, late.conflicts.length], [[], 1]);
  const moved = send({ ...t, x: 50 }, { ...t, done: true });
  assert.deepEqual([moved.ops[0].v, moved.conflicts], [{ ...t, x: 50, done: true }, []]);
});

test('two tabs that chose two values without knowing: one stays, the other is said', () => {
  const was = mOf(screen());
  const { ops, conflicts } = reconcile(at(was), [
    change(was, { ...was, maxMoves: 10 }),
    change(was, { ...was, maxMoves: 11 }),
  ]);
  assert.deepEqual([ops[0].v.maxMoves, conflicts.length], [10, 1]);
});

test('a limit set while the server does not answer, on an evening without settings, is recorded', () => {
  const doc = view(OLD);
  const session = new Session({ client: 'a', by: 'a', server: 'http://s', onChange: () => {} });
  // The screen as recorded has the settings of this device, and no limit.
  session.restore({ name: 'a', base: { ...doc, m: mOf(screen()) }, ops: [], n: 0 });
  session.change({ ...doc, m: mOf(screen({ stock: 30 })) });
  assert.equal(session.view().m.stock, 30);
});
