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

test('values are snapped and limited; bad entries are dropped', () => {
  const [t] = layoutFromText('[[102,198,99,6,2,0,"X",50,"1"],["a",0]]');
  assert.deepEqual(t, { x: 100, y: 200, k: 14, rot: 2, h: [1, 0], sh: 'I', a: 10, mir: 1, in: 1, p: null });
  assert.equal(layoutFromText('[["a",0]]').length, 0);
  assert.deepEqual(layoutToText([{ x: 0, y: 0, k: 1, h: [1, 1] }]), '[[0,0,1,0,1,1,"I",0,0,1]]');
});

test('invalid text throws', () => {
  assert.throws(() => layoutFromText('{"a":1}'), /not a layout/);
  assert.throws(() => layoutFromText('nonsense'));
});
