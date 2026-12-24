import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_SPACING, SAMPLE_PARTIES, VERSION, initialState } from '../../src/state/defaults.js';
import { migrate, normalizeTable, restore, savedSection, sectionOf, snapshot } from '../../src/state/restore.js';

test('initial state: 17 sample groups, 127 people, real spacing', () => {
  const s = initialState();
  assert.equal(s.res.length, 17);
  assert.equal(
    s.res.reduce((a, r) => a + r.p, 0),
    127,
  );
  assert.equal(SAMPLE_PARTIES.length, 17);
  assert.deepEqual([s.p.seat, s.p.side, s.p.wallc, s.p.frow, s.p.fside], [45, 35, 30, 45, 30]);
  assert.deepEqual(s.zones, [[75, 75, 210, 440]]);
  assert.equal(s.nid, 18);
  assert.notEqual(initialState().zones, s.zones, 'never shared');
});

test('restore without a valid save gives the initial state', () => {
  assert.deepEqual(restore(null), initialState());
  assert.deepEqual(restore({ tables: 'x' }), initialState());
});

test('restore completes old saves', () => {
  const s = restore({
    ver: 2,
    tables: [{ x: 10, y: 20, v: 1 }],
    res: [{ id: 1, n: 'A', p: 4, sh: 'I' }],
    p: { seat: 60, wallc: 0 },
    zones: [[75, 75, 245, 435]],
    scen: { old: { res: [{ id: 2 }] } },
    tab: 'sim',
  });
  assert.equal(s.ver, VERSION);
  assert.deepEqual(s.tables[0], { x: 10, y: 20, k: 1, h: [1, 1], rot: 1, sh: 'I', a: 0, mir: 0, in: 1 });
  assert.equal(s.res[0].sh, 'A', 'old "in line" meant automatic');
  assert.equal(s.scen.old.res[0].sh, 'A');
  assert.deepEqual([s.p.seat, s.p.side, s.p.wallc, s.p.fwallc, s.p.dims], [45, 35, 30, 0, true]);
  assert.deepEqual(s.zones, [[75, 75, 210, 440]]);
  assert.equal(s.p.main, DEFAULT_SPACING.main);
  assert.deepEqual(s.scenDel, {});
});

test('restore keeps a current save as it is', () => {
  const saved = {
    ...initialState(),
    tables: [{ x: 1, y: 2, k: 3, h: [0, 1], rot: 2, sh: 'L', a: 1, mir: 1, in: 0 }],
    zones: null,
  };
  const s = restore(saved);
  assert.deepEqual(s.tables, saved.tables);
  assert.deepEqual(s.zones, [[75, 75, 210, 440]], 'missing zones get the default');
});

test('migrate leaves unrelated values alone', () => {
  const s = migrate({ ver: 3, p: { seat: 50, side: 40, wallc: 20, dims: false, fwallc: 5 }, zones: [[1, 2, 3, 4]] });
  assert.deepEqual(s.p, { seat: 50, side: 40, wallc: 20, dims: false, fwallc: 5 });
  assert.deepEqual(s.zones, [[1, 2, 3, 4]]);
});

test('normalizeTable keeps an unrotated old table unrotated', () => {
  assert.equal(normalizeTable({ x: 0, y: 0 }).rot, 0);
});

test('snapshot has what is saved, nothing else', () => {
  const s = { ...initialState(), extra: 1 };
  assert.deepEqual(Object.keys(snapshot(s, 'layout')).sort(), [
    'gen',
    'name',
    'nid',
    'p',
    'res',
    'scen',
    'scenDel',
    'section',
    'sim',
    'tab',
    'tables',
    'ver',
    'zones',
  ]);
});

test('old section names are read as the new ones', () => {
  assert.deepEqual(['layout', 'sim', 'plan', 'more', undefined, 'x'].map(sectionOf), [
    'plan',
    'evening',
    'plan',
    'more',
    'plan',
    'plan',
  ]);
});

test('the section is saved also with a name that v3.0.1 knows', () => {
  const saved = ['plan', 'bookings', 'evening', 'more'].map((name) => snapshot(initialState(), name));
  // v3.0.1 has "layout" and "sim" only: any other name shows nothing there.
  assert.deepEqual(
    saved.map((s) => s.tab),
    ['layout', 'layout', 'sim', 'layout'],
  );
  assert.deepEqual(saved.map(savedSection), ['plan', 'bookings', 'evening', 'more']);
  assert.deepEqual([{ tab: 'sim' }, { tab: 'more' }, {}, undefined].map(savedSection), [
    'evening',
    'more',
    'plan',
    'plan',
  ]);
});

test('the evening name is saved, and defaults to 31/12', () => {
  assert.equal(restore({ tables: [], res: [] }).name, '31/12');
  assert.equal(restore(snapshot({ ...initialState(), name: 'Capodanno' }, 'plan')).name, 'Capodanno');
});

test('the evening opened in this app is kept, and old states have none', () => {
  const old = initialState();
  assert.equal('opened' in restore(old), false);
  assert.equal('opened' in snapshot(restore(old), 'plan'), false);
  assert.equal('fresh' in snapshot(restore(old), 'plan'), false);
  const s = restore({ ...old, opened: 'prova', fresh: 'x' });
  const kept = snapshot(s, 'plan');
  assert.deepEqual([kept.opened, kept.fresh], ['prova', 'x']);
});
