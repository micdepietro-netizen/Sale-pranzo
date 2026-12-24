// The planner client in the browser, from file://, in a real worker and without
// one. The product page does not use it yet: a page made for the test does.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';
import { workerDefine } from '../../planner-worker.mjs';
import { direct, directFit, evenings, inputOf, question } from '../../test/planner/inputs.js';
import { fullEvening, tightEvening } from '../../test/evenings.js';
import browserHelpers from '../browser.cjs';

const { APP, launch, openApp } = browserHelpers;
const planner = fileURLToPath(new URL('../../src/planner', import.meta.url));
const file = join(dirname(APP), 'planner-test.html');

let browser;
before(async () => {
  const out = await build({
    stdin: {
      contents: "import { createPlanner } from './client.js'; window.createPlanner = createPlanner;",
      resolveDir: planner,
    },
    bundle: true,
    minify: true,
    format: 'iife',
    target: 'es2022',
    define: await workerDefine(),
    write: false,
  });
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, `<!doctype html><div id="app"><p></p></div><script>${out.outputFiles[0].text}</script>`);
  browser = await launch();
});
after(async () => {
  await browser.close();
});

/** Counts the replies of the workers the page starts. */
const watched = () => {
  window.replies = 0;
  const Real = window.Worker;
  window.Worker = function (url) {
    const worker = new Real(url);
    worker.addEventListener('message', () => window.replies++);
    return worker;
  };
};
const blocked = () => {
  window.Worker = function () {
    throw new Error('blocked');
  };
};

async function open(init) {
  const app = await openApp(browser, { file, init });
  await app.page.evaluate(() => (window.planner = window.createPlanner()));
  return app;
}

/** Every plan of one evening, its last one and the answer to a question on it. */
const ask = (page, input, asked) =>
  page.evaluate(
    async ([input, asked]) => {
      const plans = [];
      const last = await window.planner.plan(input, { version: 7, onPlan: (plan) => plans.push(plan) });
      return { plans, last, fit: await window.planner.fit(asked, { version: 7 }) };
    },
    [input, asked],
  );

async function sameAsTheEngine(page) {
  for (const [i, input] of evenings().entries()) {
    const expected = direct(input);
    const asked = question(input, expected.last.tables);
    assert.deepEqual(
      await ask(page, input, asked),
      {
        plans: expected.plans.map((plan) => ({ ...plan, version: 7 })),
        last: { ...expected.last, version: 7 },
        fit: { ...directFit(asked), version: 7 },
      },
      `evening ${i}`,
    );
  }
}

/** Cancel, a question during a plan and an error, the same in both ways. */
async function cancelAndError(page) {
  const long = inputOf(tightEvening(1), { work: 1e7 });
  const out = await page.evaluate(
    async ([long, asked]) => {
      let fit;
      const failure = (error) => `${error.name}: ${error.message}`;
      const running = window.planner.plan(long, {
        onPlan: () => {
          fit ??= window.planner.fit(asked).then((answer) => {
            window.planner.cancel();
            return answer;
          });
        },
      });
      const plan = await running.catch(failure);
      const error = await window.planner.plan(long, { kind: 'none' }).catch(failure);
      return { plan, error, fit: (await fit).times };
    },
    [long, question(long, [])],
  );
  assert.equal(out.plan, 'AbortError: cancelled');
  assert.equal(out.error, 'Error: unknown kind of plan: none');
  assert.ok(Array.isArray(out.fit));
}

/** A long plan watched from the page: frames drawn and the tasks over 50 ms. */
const drawing = (page) =>
  page.evaluate(
    async (input) => {
      const long = [];
      const watch = new PerformanceObserver((list) => long.push(...list.getEntries().map((e) => e.duration)));
      watch.observe({ entryTypes: ['longtask'] });
      let frames = 0;
      let on = true;
      const frame = () => on && (frames++, requestAnimationFrame(frame));
      requestAnimationFrame(frame);
      const from = performance.now();
      await window.planner.plan(input);
      const took = performance.now() - from;
      on = false;
      await new Promise((done) => setTimeout(done, 100));
      watch.disconnect();
      return { took, frames, long };
    },
    inputOf(fullEvening(1), { work: 1000000 }),
  );

test('in a worker: the results of the engine, and the page goes on drawing', async (t) => {
  const { page, context, errors } = await open(watched);
  await sameAsTheEngine(page);
  assert.ok(await page.evaluate(() => window.replies > 0));
  const seen = await drawing(page);
  t.diagnostic(`plan ${Math.round(seen.took)} ms, ${seen.frames} frames, long tasks ${seen.long}`);
  assert.deepEqual(seen.long, []);
  assert.ok(seen.frames > seen.took / 50);
  await cancelAndError(page);
  assert.deepEqual(errors, []);
  await context.close();
});

test('without a worker: the same results, and the page gets turns between the steps', async (t) => {
  const { page, context, errors } = await open(blocked);
  await sameAsTheEngine(page);
  const seen = await drawing(page);
  t.diagnostic(`plan ${Math.round(seen.took)} ms, ${seen.frames} frames, long tasks ${seen.long.map(Math.round)}`);
  // A step of the engine cannot be cut from outside: the longest tasks are its own.
  assert.ok(seen.frames > 1);
  await cancelAndError(page);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a worker that fails in the browser: the page takes over', async () => {
  const { page, context, errors } = await openApp(browser, { file });
  const input = inputOf(tightEvening(2));
  const last = await page.evaluate((input) => {
    const source = URL.createObjectURL(new Blob(['throw new Error("broken")'], { type: 'text/javascript' }));
    const planner = window.createPlanner({ startWorker: () => new Worker(source) });
    return planner.plan(input);
  }, input);
  assert.deepEqual(last, { ...direct(input).last, version: undefined });
  assert.deepEqual(errors, []);
  await context.close();
});
