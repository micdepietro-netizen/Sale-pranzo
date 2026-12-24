// The client with a worker: a fake one that runs the real runner, so that it can
// be made to die or to stay silent.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPlanner } from '../../src/planner/client.js';
import { createRunner } from '../../src/planner/runner.js';
import { tightEvening } from '../evenings.js';
import { direct, inputOf, question, directFit } from './inputs.js';

const input = () => inputOf(tightEvening(1), { work: 300000 });

function fakeWorker({ silent = false, mute = false, dieAfter = Infinity } = {}) {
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
    setImmediate(() => !silent && !mute && !worker.terminated && receive(copy));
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

const turn = () => new Promise((done) => setImmediate(done));

test('a worker silent after it said it is there: the page answers the plan and the question', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const worker = fakeWorker({ mute: true });
  const planner = createPlanner({ startWorker: () => worker });
  const asked = question(input(), []);
  const both = Promise.all([check(planner), planner.fit(asked)]);
  await turn();
  t.mock.timers.tick(19000);
  assert.ok(!worker.terminated);
  t.mock.timers.tick(1000);
  assert.ok(worker.terminated);
  const [, answer] = await both;
  assert.deepEqual(answer, { ...directFit(asked), version: undefined });
});

test('a worker that says it is alive is kept, and silence counts only while something waits', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const worker = fakeWorker({ mute: true });
  const planner = createPlanner({ startWorker: () => worker });
  await turn();
  t.mock.timers.tick(100000);
  const plan = check(planner);
  for (let i = 0; i < 5; i++) {
    t.mock.timers.tick(19000);
    worker.onmessage({ data: { type: 'alive', id: 1 } });
  }
  assert.ok(!worker.terminated);
  t.mock.timers.tick(20000);
  assert.ok(worker.terminated);
  await plan;
});

test('the runner says it is alive when a second goes by without a message', async () => {
  let clock = 0;
  const replies = [];
  await new Promise((done) => {
    const receive = createRunner((reply) => (replies.push(reply), reply.type === 'done' && done()), {
      now: () => (clock += 400),
      pause: turn,
    });
    receive({ type: 'plan', id: 1, kind: 'planEvening', input: input() });
  });
  assert.ok(replies.some((reply) => reply.type === 'alive' && reply.id === 1));
});

test('the address of the worker code is given back once it is read, or the worker given up', async (t) => {
  const made = [];
  const revoked = [];
  t.mock.method(URL, 'createObjectURL', () => made[made.push(`blob:${made.length}`) - 1]);
  t.mock.method(URL, 'revokeObjectURL', (url) => revoked.push(url));
  const workers = [];
  const { Worker } = globalThis;
  globalThis.__PLANNER_WORKER__ = 'code';
  globalThis.Worker = class {
    constructor() {
      workers.push(this);
    }
    postMessage() {}
    terminate() {}
  };
  t.after(() => {
    delete globalThis.__PLANNER_WORKER__;
    globalThis.Worker = Worker;
  });
  createPlanner({ idle() {} });
  assert.deepEqual(revoked, []);
  workers[0].onmessage({ data: { type: 'ready' } });
  assert.deepEqual(revoked, ['blob:0']);
  createPlanner({ idle() {} });
  workers[1].onerror({ preventDefault() {} });
  assert.deepEqual(revoked, ['blob:0', 'blob:1']);
});

test('planning again does not give a silent worker more time', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  // Far apart and closer than the ticks: neither may start the count again.
  for (const [every, times] of [
    [15000, 2],
    [500, 40],
  ]) {
    const worker = fakeWorker({ mute: true });
    const planner = createPlanner({ startWorker: () => worker });
    await turn();
    const plans = [];
    for (let i = 0; i < times; i++) {
      plans.push(planner.plan(input()).catch((error) => error.name));
      t.mock.timers.tick(every);
    }
    assert.ok(worker.terminated, `a new plan every ${every} ms`);
    planner.cancel();
    assert.ok((await Promise.all(plans)).every((out) => out === 'AbortError' || out.work));
  }
});
