// The client without a worker: the engine runs on this thread, in slices.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPlanner } from '../../src/planner/client.js';
import { tightEvening } from '../evenings.js';
import { direct, directFit, evenings, inputOf, question } from './inputs.js';

const bare = (answer) => {
  const rest = { ...answer };
  delete rest.version;
  return rest;
};

/** Plans with a planner, keeping every plan it gives. */
async function collect(planner, input, options) {
  const plans = [];
  const last = await planner.plan(input, { ...options, onPlan: (plan) => plans.push(plan) });
  return { plans, last };
}

test('the same plans, in the same order, with the same work as the engine, and the same answers', async () => {
  const planner = createPlanner();
  const all = evenings();
  assert.ok(all.length >= 10);
  for (const [i, input] of all.entries()) {
    const expected = direct(input);
    const { plans, last } = await collect(planner, input, { version: i });
    assert.ok(plans.length, `evening ${i} has a plan`);
    assert.deepEqual(plans.map(bare), expected.plans, `plans of evening ${i}`);
    assert.deepEqual(bare(last), expected.last, `last plan of evening ${i}`);
    assert.ok([...plans, last].every((plan) => plan.version === i));
    const asked = question(input, expected.last.tables);
    assert.deepEqual(await planner.fit(asked, { version: i }), { ...directFit(asked), version: i });
  }
});

test('a question during a plan is answered before its end and changes neither', async () => {
  const planner = createPlanner();
  const input = inputOf(tightEvening(1), { work: 300000 });
  const expected = direct(input);
  const order = [];
  let answer;
  const asked = question(input, expected.plans[0].tables);
  const last = await planner
    .plan(input, {
      onPlan: () => {
        answer ??= planner.fit(asked).then((out) => (order.push('fit'), out));
      },
    })
    .then((plan) => (order.push('plan'), plan));
  assert.deepEqual(order, ['fit', 'plan']);
  assert.deepEqual(bare(await answer), directFit(asked));
  assert.deepEqual(bare(last), expected.last);
});

test('the thread gets turns while a plan goes on', async () => {
  const planner = createPlanner();
  let turns = 0;
  const timer = setInterval(() => turns++, 1);
  await planner.plan(inputOf(tightEvening(1), { work: 300000 }));
  clearInterval(timer);
  assert.ok(turns > 0);
});

test('a new plan and cancel stop the one running, not the questions', async () => {
  const planner = createPlanner();
  const long = inputOf(tightEvening(1), { work: 1e7 });
  const short = inputOf(tightEvening(2));
  const seen = [];
  const first = planner.plan(long, { onPlan: () => seen.push('first') });
  const second = planner.plan(short);
  await assert.rejects(first, { name: 'AbortError', message: 'cancelled' });
  assert.deepEqual(bare(await second), direct(short).last);
  assert.deepEqual(seen, []);
  // Cancelled when it already has a plan, it gives no more.
  let third;
  await new Promise((started) => {
    third = planner.plan(long, {
      onPlan: () => {
        seen.push('third');
        started();
      },
    });
  });
  const asked = question(short, []);
  const answer = planner.fit(asked);
  planner.cancel();
  await assert.rejects(third, { name: 'AbortError' });
  assert.deepEqual(bare(await answer), directFit(asked));
  const given = seen.length;
  await planner.plan(short);
  assert.equal(seen.length, given);
  planner.cancel();
});

test('errors are rejections with a message and the data stay as they are', async () => {
  const planner = createPlanner();
  const input = inputOf(tightEvening(2));
  const before = structuredClone(input);
  await assert.rejects(planner.plan(input, { kind: 'updateEvening' }), /unknown kind of plan: updateEvening/);
  await assert.rejects(planner.plan({ ...input, reservations: null }), (e) => e.message.length > 0);
  await assert.rejects(planner.fit({ ...input, reservation: null }), (e) => e.message.length > 0);
  await assert.rejects(planner.plan({ ...input, env: { resById() {} } }), { name: 'DataCloneError' });
  await assert.rejects(
    planner.plan(input, {
      onPlan: () => {
        throw new Error('page broke');
      },
    }),
    /page broke/,
  );
  await planner.plan(input);
  assert.deepEqual(input, before);
});

test('a plan changed by the page does not reach the search', async () => {
  const planner = createPlanner();
  const input = inputOf(tightEvening(1), { work: 300000 });
  const last = await planner.plan(input, {
    onPlan: (plan) => {
      for (const t of plan.tables) t.x += 5;
      plan.tables.length = 0;
      plan.missing.length = 0;
    },
  });
  assert.deepEqual(bare(last), direct(input).last);
});

test('a plan cancelled from onPlan, which then throws: the error of the page is reported', async (t) => {
  const reported = t.mock.method(console, 'error', () => {});
  const planner = createPlanner();
  const broke = new Error('page broke');
  await assert.rejects(
    planner.plan(inputOf(tightEvening(2)), {
      onPlan: () => {
        planner.cancel();
        throw broke;
      },
    }),
    { name: 'AbortError' },
  );
  assert.equal(reported.mock.calls[0].arguments[0], broke);
});

test('without a worker the questions are answered in the order asked', async (t) => {
  const Real = globalThis.MessageChannel;
  t.after(() => (globalThis.MessageChannel = Real));
  let slow = true;
  // The first turn asked for comes late: the order across channels is not promised.
  globalThis.MessageChannel = class {
    constructor() {
      const { port1, port2 } = new Real();
      this.port1 = port1;
      const late = slow;
      slow = false;
      this.port2 = { postMessage: (data) => setTimeout(() => port2.postMessage(data), late ? 30 : 0) };
    }
  };
  const planner = createPlanner();
  const asked = question(inputOf(tightEvening(2)), []);
  const order = [];
  await Promise.all([1, 2].map((n) => planner.fit(asked).then(() => order.push(n))));
  assert.deepEqual(order, [1, 2]);
});
