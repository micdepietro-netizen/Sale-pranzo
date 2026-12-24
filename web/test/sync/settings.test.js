// The shared settings: values, and evenings saved before they had them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initialState } from '../../src/state/defaults.js';
import { applyView } from '../../src/sync/apply.js';
import { applyOps, emptyDoc, toDoc } from '../../src/sync/doc.js';
import { overwritten, reconcile } from '../../src/sync/merge.js';
import { Session } from '../../src/sync/session.js';
import { bySetting, outgoing } from '../../src/sync/settings.js';

const screen = (sim = {}, p = {}) => {
  const s = { ...initialState(), tables: [], res: [] };
  Object.assign(s.sim, sim);
  Object.assign(s.p, p);
  return s;
};
const mOf = (s) => toDoc(s, () => 'x').m;
/** The settings without doors, party and merge. */
const entriesOf = (m) => Object.fromEntries(Object.entries(m).filter(([k]) => !(k in OLD)));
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
  assert.deepEqual([s.p.chair, s.sim.stock], [55, 30], 'no number of tables given there');
});

test('a number of tables that the evening does not say is not given yet: the one here stays', () => {
  const s = screen({ stock: 30 });
  applyView(s, view(mOf(screen()), { was: mOf(s) }), touching());
  applyView(s, view(mOf(screen())), null);
  assert.equal(s.sim.stock, 30);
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
  const entries = entriesOf(mine);
  assert.deepEqual(outgoing(OLD, mine, mine, false), { m: OLD, fill: null });
  assert.deepEqual(outgoing(OLD, mine, mine, true), { m: mine, fill: entries });
  const changed = outgoing(OLD, { ...mine, chair: 50 }, mine, false);
  assert.deepEqual([changed.m.chair, changed.fill], [50, entries], 'filled with what was held');
  // An evening with its settings but no number of tables yet.
  const given = mOf(screen());
  assert.deepEqual(outgoing(given, mine, mine, false), { m: given, fill: null });
  assert.deepEqual(outgoing(given, mine, mine, true), { m: mine, fill: { stock: 30 } });
});

test('a bad setting of the server is not written over by opening nor by another change', () => {
  const mine = mOf(screen({ stock: 30 }));
  const there = { ...mine, chair: 'x', stock: -1 };
  assert.deepEqual(outgoing(there, mine, mine, false).m, there);
  assert.deepEqual(outgoing(there, mine, mine, true), { m: there, fill: null });
  assert.equal(outgoing(there, { ...mine, chair: 50 }, mine, false).m.chair, 50, 'a choice stands');
});

const change = (id, w, v, more = {}) => ({ k: 'm', id, w, v, ...more });
const at = (m) => ({ ...emptyDoc(), m });
const fill = (v) => ({ k: 'mf', v, w: null, f: true, fill: true });

test('settings filled in go only on an evening that has none of them', () => {
  assert.deepEqual(applyOps(at(OLD), [fill({ chair: 50, seat: 45 })]).m, { ...OLD, chair: 50, seat: 45 });
  assert.deepEqual(applyOps(at({ chair: 40 }), [fill({ chair: 50, seat: 45 })]).m, { chair: 40 });
  assert.deepEqual(reconcile(at({ chair: 40 }), [fill({ chair: 50 })]).ops, []);
  assert.deepEqual(reconcile(at(OLD), [fill({ chair: 50 })]).ops, [fill({ chair: 50 })]);
  assert.deepEqual(overwritten(at({ chair: 40 }), [fill({ chair: 50 })]).back, []);
});

test('two different settings changed on two devices both stand', () => {
  const was = mOf(screen({ stock: 30 }));
  const { ops, conflicts } = reconcile(at({ ...was, seat: 60 }), [change('chair', 45, 50)]);
  assert.deepEqual([ops.map((o) => [o.id, o.v]), conflicts], [[['chair', 50]], []]);
});

test('the same setting changed on two devices: the one there stays, and is said', () => {
  const was = mOf(screen({ date: '2026-12-31' }));
  const { ops, conflicts } = reconcile(at({ ...was, chair: 60 }), [change('chair', 45, 50)]);
  assert.deepEqual([ops, conflicts.map((c) => [c.k, c.id, c.gone])], [[], [['m', 'chair', false]]]);
  const gone = reconcile(at(mOf(screen())), [change('date', '2026-12-31', '2027-01-01')]);
  assert.deepEqual(
    gone.conflicts.map((c) => c.gone),
    [false],
    'the date was removed meanwhile',
  );
});

test('a date removed here is removed there', () => {
  const was = mOf(screen({ date: '2026-12-31' }));
  const { ops } = reconcile(at({ ...was, seat: 60 }), [change('date', '2026-12-31', null)]);
  assert.deepEqual(
    ops.map((o) => [o.id, o.v]),
    [['date', null]],
  );
});

test('two tabs that chose two values without knowing: one stays, the other is said', () => {
  const { ops, conflicts } = reconcile(at(mOf(screen())), [change('maxMoves', 4, 10), change('maxMoves', 4, 11)]);
  assert.deepEqual([ops[0].v, conflicts.length], [10, 1]);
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

test('a limit set while the server does not answer, on an evening without settings, is recorded', () => {
  const doc = view(OLD);
  const session = new Session({ client: 'a', by: 'a', server: 'http://s', onChange: () => {} });
  // The screen as recorded has the settings of this device, and no limit.
  session.restore({ name: 'a', base: { ...doc, m: mOf(screen()) }, ops: [], n: 0 });
  session.change({ ...doc, m: mOf(screen({ stock: 30 })) });
  assert.equal(session.view().m.stock, 30);
});

test('changes kept with all the settings together are read as one for each', () => {
  const was = mOf(screen({ stock: 30 }));
  const three = { doors: false, party: false, merge: false };
  // As 3.0.1 kept them, and with the entries.
  assert.deepEqual(bySetting([{ k: 'm', w: three, v: { ...three, doors: true }, s: true }]), [
    { k: 'm', id: 'doors', w: false, v: true, s: true },
  ]);
  const ops = bySetting([{ k: 'm', w: was, v: { ...was, chair: 50 }, h: [{ ...was, chair: 47 }] }]);
  const entries = entriesOf(was);
  assert.deepEqual(ops, [fill(entries), { k: 'm', id: 'chair', w: 45, v: 50, h: [47] }]);
  assert.deepEqual(bySetting([{ k: 'm', w: was, v: was, f: true, fill: true }]), [fill(entries)]);
  const session = new Session({ client: 'a', by: 'a', server: 'http://s', onChange: () => {} });
  session.restore({ name: 'a', base: view(OLD), ops: [{ k: 'm', w: was, v: { ...was, chair: 50 } }], n: 1 });
  assert.deepEqual([session.view().m.chair, session.view().m.stock], [50, 30]);
});

test('a number of tables missing on screen removes nobody else’s', () => {
  const given = mOf(screen({ stock: 30 }));
  const none = mOf(screen());
  // As after "Annulla" of an opening, which brings back that there was none.
  for (const acting of [false, true]) assert.deepEqual(outgoing(given, none, given, acting), { m: given, fill: null });
  assert.equal(outgoing(given, { ...none, chair: 50 }, given, false).m.stock, 30);
});
