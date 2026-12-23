import assert from 'node:assert/strict';
import { test } from 'node:test';
import { History } from '../../src/state/history.js';

test('undo returns copies in reverse order', () => {
  const h = new History();
  assert.equal(h.empty, true);
  assert.equal(h.pop(), null);
  const tables = [{ x: 1 }];
  h.push(tables);
  tables[0].x = 2;
  h.push('[{"x":3}]');
  assert.deepEqual(h.pop(), [{ x: 3 }]);
  assert.deepEqual(h.pop(), [{ x: 1 }], 'stored before the change');
  assert.equal(h.empty, true);
});

test('keeps only the last versions', () => {
  const h = new History(2);
  [1, 2, 3].forEach((x) => h.push([{ x }]));
  assert.deepEqual(h.pop(), [{ x: 3 }]);
  assert.deepEqual(h.pop(), [{ x: 2 }]);
  assert.equal(h.pop(), null);
});
