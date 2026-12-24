// The minimum spaces. The value changes at once; the whole plan is calculated
// again at most four times a second, so that a held button stays quick.
import { ctx, rev } from '../context.js';
import { save } from '../storage.js';
import { busy } from '../view.js';

const PAUSE = 250;
let last = -PAUSE;
let timer = 0;

function calculate() {
  clearTimeout(timer);
  timer = 0;
  last = performance.now();
  ctx.refresh();
}

export function setSpacing(key, value) {
  // Not under the tables being arranged.
  if (busy.peek()) return;
  ctx.S.p[key] = value;
  const wait = last + PAUSE - performance.now();
  if (wait <= 0) return calculate();
  // Saved now: the app may be closed before the calculation.
  save();
  timer ||= setTimeout(calculate, wait);
  rev.value = rev.peek() + 1;
}

/** Calculates now what is still waiting. */
export function flushSpacing() {
  if (timer) calculate();
}
