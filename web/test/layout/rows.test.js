import assert from 'node:assert/strict';
import { test } from 'node:test';
import { partyRows, rowCapacity, rowsY } from '../../src/layout/rows.js';
import { DEFAULT_SPACING } from '../../src/state/defaults.js';
import { chairZones } from '../../src/tables/shape.js';

const p = { ...DEFAULT_SPACING };

test('the longest line across Quadrata: 11 modules without heads (880 of 886 cm)', () => {
  assert.equal(rowCapacity(p), 22);
});

test('four rows fit Quadrata, evenly spaced', () => {
  const party = { ...p, party: true };
  const ys = rowsY(party);
  assert.equal(ys.length, 4);
  const steps = ys.slice(1).map((y, i) => y - ys[i]);
  assert.ok(
    steps.every((d) => d >= 80 + 2 * 45 + 45),
    'at least 45 cm between the chairs of two rows',
  );
});

test('party preset: four centred tables of 9 modules with heads, 20 seats each', () => {
  const rows = partyRows({ ...p, party: true });
  assert.equal(rows.length, 4);
  for (const t of rows) {
    assert.equal(t.k, 9);
    assert.deepEqual(t.h, [1, 1]);
    assert.equal(t.x, 1540);
    assert.equal(chairZones(t, 45).length, 20);
  }
});
