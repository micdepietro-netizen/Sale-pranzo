// The warm-up: only in a worker, once the page is idle, and never before a
// question of the page.
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { test } from 'node:test';
import { createPlanner } from '../../src/planner/client.js';
import { createRunner } from '../../src/planner/runner.js';
import { warmUp } from '../../src/planner/warm.js';
import { tightEvening } from '../evenings.js';
import { direct, inputOf } from './inputs.js';

function fakeWorker() {
  const sent = [];
  const worker = { sent, postMessage: (message) => sent.push(message.type), terminate() {} };
  // The client listens once it has the worker; then this one says it is there.
  queueMicrotask(() => worker.onmessage?.({ data: { type: 'ready' } }));
  return worker;
}

test('it runs plans and questions to the end, in many steps', () => {
  let steps = 0;
  const run = warmUp();
  let out = run.next();
  for (; !out.done; out = run.next()) steps++;
  assert.ok(steps > 4);
  assert.ok(out.value.plans >= 2);
  assert.ok(out.value.fitted >= 1 && out.value.refused >= 1);
});

test('asked of the worker when the page is idle', async () => {
  const worker = fakeWorker();
  let later;
  createPlanner({ startWorker: () => worker, idle: (run) => (later = run) });
  assert.deepEqual(worker.sent, []);
  later();
  assert.deepEqual(worker.sent, ['warm']);
  await sleep(0);
});

test('not after a question, and not without a worker', async () => {
  const worker = fakeWorker();
  let later;
  const planner = createPlanner({ startWorker: () => worker, idle: (run) => (later = run) });
  planner.fit(inputOf(tightEvening(1))).catch(() => {});
  later();
  assert.deepEqual(worker.sent, ['fit']);
  later = undefined;
  createPlanner({ startWorker: () => null, idle: (run) => (later = run) });
  assert.equal(later, undefined);
  await sleep(0);
});

test('by itself the page waits to be idle', async (t) => {
  const worker = fakeWorker();
  createPlanner({ startWorker: () => worker });
  globalThis.requestIdleCallback = (run) => run();
  t.after(() => delete globalThis.requestIdleCallback);
  await sleep(1100);
  assert.deepEqual(worker.sent, ['warm']);
});

test('a question stops it', async () => {
  const replies = [];
  let pauses = 0;
  let receive;
  const input = inputOf(tightEvening(2));
  const stopped = new Promise((done) => {
    receive = createRunner((reply) => (replies.push(reply), reply.type === 'done' && done()), {
      // Every step ends a slice.
      now: () => (pauses += 1000),
      pause: () => new Promise((next) => setImmediate(next)),
    });
  });
  receive({ type: 'warm' });
  receive({ type: 'plan', id: 1, kind: 'planEvening', input });
  await stopped;
  assert.deepEqual(replies.at(-1).plan, direct(input).last);
  assert.ok(replies.every((reply) => reply.id === 1));
});
