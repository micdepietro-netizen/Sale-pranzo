import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alternatives, differs } from '../../src/engine/other.js';
import { solve } from '../../src/engine/plan.js';
import { assertClean, group, inputFor } from './insert.kit.js';

const all = (run) => {
  let step = run.next();
  while (!step.done) step = run.next();
  return step.value;
};

test('up to two plans that differ from the best and from each other, the same every run', () => {
  const reservations = [2, 4, 6, 3, 4, 2].map((p, i) => group(i + 1, p, '20:30'));
  const input = inputFor(reservations, { work: 100000 });
  const { best } = solve(input);
  const out = all(alternatives(input, best));
  assert.equal(out.length, 2);
  for (const plan of out) {
    assert.ok(differs(best, plan, reservations));
    assertClean(plan.tables, reservations, input);
  }
  assert.ok(differs(out[0], out[1], reservations));
  assert.deepEqual(all(alternatives(input, best)), out);
});

test('one that wins by the usual comparison comes first, as the best plan', () => {
  const reservations = [2, 4, 6, 3, 4, 2].map((p, i) => group(i + 1, p, '20:30'));
  const input = inputFor(reservations, { work: 100000 });
  const { best } = solve(input);
  // The same plan told as seating one person less: any other with everyone wins.
  const out = all(alternatives(input, { ...best, people: best.people - 1 }));
  assert.deepEqual(
    out.map((plan) => !!plan.best),
    [true, false],
  );
  assert.ok(out.every((plan) => plan.people === best.people));
  assert.ok(all(alternatives(input, best)).every((plan) => !plan.best));
});

test('nothing is invented when there is no other plan', () => {
  const input = inputFor([], { work: 0 });
  assert.deepEqual(all(alternatives(input, solve(input).best)), []);
});
