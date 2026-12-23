import assert from 'node:assert/strict';
import { test } from 'node:test';
import { layoutFromText, layoutToText } from '../../src/state/layouttext.js';
import { table } from '../helpers.js';

test('round trip', () => {
  const tables = [
    table({ x: 100, y: 200, k: 3, rot: 1, h: [1, 0], sh: 'L', a: 2, mir: 1, in: 0 }),
    table({ x: 5, y: 10 }),
  ];
  const text = layoutToText(tables);
  assert.equal(text, '[[100,200,3,1,1,0,"L",2,1,0],[5,10,1,0,1,1,"I",0,0,1]]');
  assert.deepEqual(layoutFromText(text), tables);
});

test('a table past the edges of the plan comes back as it was', () => {
  // A table keeps its center when it changes, and is not held inside.
  const tables = [table({ x: -15, y: 200, k: 4 }), table({ x: 2405, y: 1605 })];
  assert.deepEqual(layoutFromText(layoutToText(tables)), tables);
});

test('values are snapped and limited', () => {
  const [t] = layoutFromText('[[102,198,99,6,2,0,"U",50,"1"]]');
  assert.deepEqual(t, { x: 100, y: 200, k: 14, rot: 2, h: [1, 0], sh: 'U', a: 10, mir: 1, in: 1, p: null });
  assert.equal(layoutFromText('[[0,0]]')[0].sh, 'I');
  assert.deepEqual(layoutFromText('[]'), []);
  assert.deepEqual(layoutToText([{ x: 0, y: 0, k: 1, h: [1, 1] }]), '[[0,0,1,0,1,1,"I",0,0,1]]');
});

test('one entry that is not a table rejects the whole text', () => {
  const good = '[100,200,2,0,1,1,"I",0,0,1]';
  for (const bad of [
    '1',
    '"a"',
    'null',
    '[]',
    '["a",0]',
    '["100","200"]',
    '[100]',
    '[1e999,200]',
    '[100,-1e999]',
    '[100,null]',
    '[100,200,2,0,1,1,"X"]',
    '{"id":1,"n":"Rossi","t":"20:30","p":4}',
  ]) {
    assert.throws(() => layoutFromText(`[${good},${bad}]`), /not a layout/, bad);
  }
});

test('invalid text throws', () => {
  assert.throws(() => layoutFromText('{"a":1}'), /not a layout/);
  assert.throws(() => layoutFromText('nonsense'));
});
