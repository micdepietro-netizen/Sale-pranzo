import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initialState } from '../../src/state/defaults.js';
import { deleteEvening, eveningNames, loadEvening, saveEvening } from '../../src/state/evenings.js';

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
  assert.deepEqual(s.tables, [{ x: 1, y: 2, k: 1, h: [1, 1] }]);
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
