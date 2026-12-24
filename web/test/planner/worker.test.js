// The client with a worker: a fake one that runs the real runner, so that it can
// be made to die or to stay silent.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPlanner } from '../../src/planner/client.js';
import { createRunner } from '../../src/planner/runner.js';
import { tightEvening } from '../evenings.js';
import { direct, inputOf, question, directFit } from './inputs.js';

const input = () => inputOf(tightEvening(1), { work: 300000 });

function fakeWorker({ silent = false, dieAfter = Infinity } = {}) {
  const worker = { sent: [], terminated: false };
  let replies = 0;
  const later = (data) =>
    setImmediate(() => {
      if (worker.terminated) return;
      if (data.type === 'plan' && ++replies > dieAfter) return worker.onerror({ preventDefault() {} });
      worker.onmessage({ data });
    });
  const receive = createRunner((reply) => later(structuredClone(reply)));
  worker.postMessage = (message) => {
    worker.sent.push(message.type);
    const copy = structuredClone(message);
    setImmediate(() => !silent && !worker.terminated && receive(copy));
  };
  worker.terminate = () => {
    worker.terminated = true;
    receive({ type: 'cancel', id: 1 });
  };
  if (!silent) later({ type: 'ready' });
  return worker;
}

async function check(planner) {
  const data = input();
  const expected = direct(data);
  const plans = [];
  const last = await planner.plan(data, { onPlan: (plan) => plans.push(plan.work) });
  assert.deepEqual(last, { ...expected.last, version: undefined });
  assert.deepEqual(
    plans,
    expected.plans.map((plan) => plan.work),
  );
}

test('answers from the worker', async () => {
  const worker = fakeWorker();
  await check(createPlanner({ startWorker: () => worker }));
  assert.deepEqual(worker.sent, ['plan']);
});

test('a worker that dies during a plan: the page finishes it, no plan given twice', async () => {
  const worker = fakeWorker({ dieAfter: 1 });
  await check(createPlanner({ startWorker: () => worker }));
  assert.ok(worker.terminated);
});

test('a worker that says nothing is given up, what was asked is answered', async () => {
  const worker = fakeWorker({ silent: true });
  const planner = createPlanner({ startWorker: () => worker, startTimeout: 10 });
  const asked = question(input(), []);
  assert.deepEqual(await planner.fit(asked), { ...directFit(asked), version: undefined });
  assert.ok(worker.terminated);
  await check(planner);
});

test('a worker that cannot start', async (t) => {
  t.mock.method(console, 'warn', () => {});
  await check(
    createPlanner({
      startWorker: () => {
        throw new Error('blocked');
      },
    }),
  );
});
