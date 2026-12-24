// A request that comes during the warm-up waits for the step that goes on. This
// file runs in a process of its own, so that the engine is as cold as in a new
// worker.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { warmUp } from '../../src/planner/warm.js';

/** Milliseconds this thread has worked: unlike the clock, a busy machine adds little. */
const worked = () => {
  const { user, system } = process.threadCpuUsage();
  return (user + system) / 1000;
};

test('no step of a cold warm-up is long', (t) => {
  const run = warmUp();
  let last = worked();
  const from = last;
  let longest = 0;
  let done = false;
  while (!done) {
    ({ done } = run.next());
    const now = worked();
    longest = Math.max(longest, now - last);
    last = now;
  }
  const share = longest / (last - from);
  t.diagnostic(`longest step ${Math.round(longest)} ms of work, ${Math.round(share * 100)}% of the warm-up`);
  // Milliseconds say more about the machine and the coverage than about the
  // code, so the step is held against the whole: one that brings in the engine
  // at once is most of it.
  assert.ok(share < 0.35, `${Math.round(share * 100)}% in one step`);
});
