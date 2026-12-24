import assert from 'node:assert/strict';
import { test } from 'node:test';
import { redoEvening, updateEvening } from '../../src/engine/keep.js';
import { solve } from '../../src/engine/plan.js';
import { table } from '../helpers.js';
import { assertClean, group, inputFor, own, spot } from './insert.kit.js';

const last = (run) => {
  const seen = [];
  for (let step = run.next(); ; step = run.next()) {
    if (step.value) seen.push(step.value);
    if (step.done) return { seen, out: step.value };
  }
};

test('updating keeps the tables people have and seats the others', () => {
  const reservations = [group(1, 4, '20:30'), group(2, 2, '20:30'), group(3, 4, '20:00')];
  const tables = [table({ x: 1600, y: 800, k: 2, h: [0, 0], p: 1 }), table({ x: 1900, y: 800, p: 2 })];
  const input = inputFor(reservations, { tables });
  const before = structuredClone(tables);
  const { seen, out } = last(updateEvening(input));
  assert.deepEqual(tables, before);
  assert.deepEqual(out.missing, []);
  assert.equal(out.proposal, null);
  assert.equal(seen[0].proposal, null);
  assert.deepEqual(own(out.tables, 1).map(spot), [[1600, 800]]);
  assert.deepEqual(own(out.tables, 2).map(spot), [[1900, 800]]);
  assertClean(out.tables, reservations, input);
  assert.deepEqual(last(updateEvening(input)).out, out);
});

test('for who is still out a change of table is proposed apart, never for a fixed one', () => {
  const reservations = [group(1, 2, '20:30'), group(2, 4, '20:30', { cap: 'no' })];
  // The couple has the only table for four; a table for two is free.
  const tables = [table({ x: 1600, y: 800, k: 2, h: [0, 0], p: 1 }), table({ x: 1900, y: 800, h: [0, 0] })];
  const input = inputFor(reservations, { tables, limits: { stock: 3, maxMoves: 0 }, now: 1200 });
  const { out } = last(updateEvening(input));
  assert.deepEqual(
    out.missing.map((m) => m.id),
    [2],
  );
  assert.deepEqual(own(out.tables, 1).map(spot), [[1600, 800]]);
  assert.deepEqual(out.proposal.missing, []);
  assert.deepEqual(
    out.proposal.changes.map((c) => [c.id, c.from.map(spot), c.to.map(spot)]),
    [[1, [[1600, 800]], [[1900, 800]]]],
  );
  assertClean(out.proposal.tables, reservations, input);
  const locked = [{ ...tables[0], lock: true }, tables[1]];
  assert.equal(last(updateEvening({ ...input, tables: locked })).out.proposal, null);
});

test('starting again never gives back less than the present plan', () => {
  const reservations = [group(1, 4, '20:30'), group(2, 2, '20:30'), group(3, 6, '20:30')];
  const planned = solve(inputFor(reservations)).best;
  const same = last(redoEvening(inputFor(reservations, { tables: planned.tables })));
  assert.deepEqual(same.out.tables, planned.tables);
  assert.equal(same.seen[0].people, planned.people);
  // A table far larger than the couple needs is given up for a better plan.
  const wasteful = inputFor([reservations[1]], { tables: [table({ x: 1600, y: 800, k: 3, p: 2 })] });
  const { out } = last(redoEvening(wasteful));
  assert.deepEqual(out.missing, []);
  assert.equal(own(out.tables, 2)[0].k, 1);
  assertClean(out.tables, [reservations[1]], wasteful);
});
