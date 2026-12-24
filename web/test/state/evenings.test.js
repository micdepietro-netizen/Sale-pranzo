import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initialState } from '../../src/state/defaults.js';
import {
  deleteEvening,
  eveningNames,
  fingerprint,
  isChanged,
  isOpen,
  isUnsaved,
  loadEvening,
  saveEvening,
} from '../../src/state/evenings.js';

test('save, list, load and delete evenings', () => {
  const s = initialState();
  s.tables = [{ x: 1, y: 2, k: 1, h: [1, 1] }];
  s.p.doors = true;
  s.p.party = true;
  saveEvening(s, '31/12', 1000);
  saveEvening(s, 'prova', 2000);
  assert.deepEqual(eveningNames(s), ['prova', '31/12']);
  assert.deepEqual(s.scen['31/12'].tables, s.tables);
  assert.notEqual(s.scen['31/12'].tables, s.tables, 'a copy');
  assert.deepEqual(
    [s.scen['31/12'].doors, s.scen['31/12'].party, s.scen['31/12'].merge, s.scen['31/12'].savedAt],
    [true, true, false, 1000],
  );

  s.tables = [];
  s.p.doors = false;
  s.p.party = false;
  s.nid = 1;
  assert.equal(loadEvening(s, '31/12'), true);
  // Completed as those of a saved state.
  assert.deepEqual(s.tables, [{ x: 1, y: 2, k: 1, h: [1, 1], rot: 0, sh: 'I', a: 0, mir: 0, in: 1 }]);
  assert.deepEqual([s.p.doors, s.p.party, s.p.merge], [true, true, false]);
  assert.equal(s.nid, 18, 'next id after the loaded reservations');
  assert.equal(loadEvening(s, 'missing'), false);

  assert.equal(deleteEvening(s, 'prova', 3000), true);
  assert.deepEqual(eveningNames(s), ['31/12']);
  assert.deepEqual(s.scenDel, { prova: 3000 });
  assert.equal(deleteEvening(s, 'prova'), false);
  assert.equal(deleteEvening(s, ''), false);
  saveEvening(s, 'prova', 4000);
  assert.deepEqual(s.scenDel, {}, 'saving again forgets the deletion');
});

test('works on states without the evening fields', () => {
  const s = { ...initialState(), scen: undefined, scenDel: undefined };
  assert.deepEqual(eveningNames(s), []);
  saveEvening(s, 'a', 1);
  assert.deepEqual(eveningNames(s), ['a']);
  s.scenDel = undefined;
  s.scen.a.zones = undefined;
  assert.equal(loadEvening(s, 'a'), true);
  assert.deepEqual(s.zones, []);
  assert.equal(deleteEvening(s, 'a', 2), true);
});

test('evenings without a timestamp sort last', () => {
  const s = { ...initialState(), scen: { a: {}, b: { savedAt: 5 } } };
  assert.deepEqual(eveningNames(s), ['b', 'a']);
});

test('open only when saved or opened here; changed when plan or list differ', () => {
  const s = initialState();
  s.tables = [{ x: 100, y: 200, k: 1, h: [1, 1], p: null }];
  saveEvening(s, '31/12', 1000);
  assert.equal(isOpen(s), false, 'a state of the old app only has the name');
  assert.equal(isChanged(s), false);
  s.opened = '31/12';
  assert.equal(isOpen(s), true);
  // Fields the old app did not write, and another order of the keys, are no change.
  s.tables = [{ h: [1, 1], k: 1, y: 200, x: 100, rot: 0, sh: 'I', a: 0, mir: 0, in: 1 }];
  assert.equal(isChanged(s), false);
  for (const change of [
    () => (s.tables[0].x = 105),
    () => (s.res[0].p += 1),
    () => (s.zones = []),
    () => (s.p.party = true),
  ]) {
    loadEvening(s, '31/12');
    change();
    assert.equal(isChanged(s), true, String(change));
  }
  delete s.scen['31/12'];
  assert.equal(isOpen(s), false);
});

test('unsaved: neither a saved evening nor the plan of the first start', () => {
  const s = initialState();
  s.tables = [{ x: 100, y: 200, k: 1, h: [1, 1] }];
  assert.equal(isUnsaved(s), true);
  s.fresh = fingerprint(s);
  assert.equal(isUnsaved(s), false);
  s.tables[0].x = 105;
  assert.equal(isUnsaved(s), true);
  saveEvening(s, 'prova', 1000);
  assert.equal(isUnsaved(s), false);
});
