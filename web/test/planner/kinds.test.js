// The worker answers every kind of plan the screens ask for.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRunner } from '../../src/planner/runner.js';
import { inputOf } from './inputs.js';

const input = inputOf({ reservations: [{ id: 'a', n: 'Rossi', p: 4, t: '20:00', d: 90 }], stock: 20 }, { now: null });

async function answer(kind, more) {
  const replies = [];
  const ended = new Promise((done) => {
    const take = createRunner((reply) => {
      replies.push(reply);
      if (reply.type === 'done' || reply.type === 'error') done();
    });
    take({ type: 'plan', id: 1, kind, input: { ...input, ...more } });
  });
  await ended;
  return replies.at(-1);
}

for (const kind of ['planEvening', 'updateEvening', 'redoEvening'])
  test(`the worker answers ${kind}`, async () => {
    const { type, plan } = await answer(kind);
    assert.equal(type, 'done');
    assert.equal(plan.people, 4);
  });

test('the worker answers alternatives to the plan in the input', async () => {
  const { plan } = await answer('planEvening');
  const last = await answer('alternatives', { plan });
  assert.equal(last.type, 'done');
  assert.ok(Array.isArray(last.plan));
});
