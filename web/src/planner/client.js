// The engine for the page, in a worker or, when that cannot be, in the page
// itself in short slices. The page uses only this.
//
// input is plain data: {reservations, tables, settings, zones, sim: {open, reset,
// order}, limits, now, work, seed}; fit also takes reservation, the one asked.
/* global __PLANNER_WORKER__ */
import { createRunner, nextTurn } from './runner.js';

/** Milliseconds a worker has to say that it is there. */
export const START_TIMEOUT = 10000;

/** The worker from the code build.mjs puts in the page; null where there is none. */
function blobWorker() {
  const source = typeof __PLANNER_WORKER__ === 'string' ? __PLANNER_WORKER__ : null;
  if (!source) return null;
  return new Worker(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })));
}

/** Milliseconds after opening before the page is asked when it is idle. */
const WARM_AFTER = 1000;

/** Runs once the page has opened and has nothing else to do. */
function whenIdle(run) {
  setTimeout(() => (globalThis.requestIdleCallback ?? ((late) => late()))(run), WARM_AFTER);
}

const cancelled = () => Object.assign(new Error('cancelled'), { name: 'AbortError' });

/**
 * @param {{startWorker?:()=>Worker|null, startTimeout?:number, idle?:(run:()=>void)=>void}} [options]
 *   for the tests
 * Every answer carries the version passed with its question. A plan replaced or
 * cancelled is rejected with an AbortError.
 */
export function createPlanner({ startWorker = blobWorker, startTimeout = START_TIMEOUT, idle = whenIdle } = {}) {
  // The questions not answered yet, by id.
  const asked = new Map();
  let ids = 0;
  let worker = null;
  let timer;
  let runner = null;

  /** Sends to the worker, or to the runner of the page on a later turn. */
  function post(message) {
    if (worker) return worker.postMessage(message);
    runner ??= createRunner(receive);
    const copy = structuredClone(message);
    nextTurn().then(() => runner(copy));
  }

  /** The worker is gone: what it had not answered is asked again here. */
  function giveUp(event) {
    event?.preventDefault?.();
    if (!worker) return;
    clearTimeout(timer);
    worker.terminate();
    worker = null;
    for (const question of asked.values()) {
      question.got = 0;
      post(question.message);
    }
  }

  function receive(reply) {
    if (reply.type === 'ready') return clearTimeout(timer);
    const question = asked.get(reply.id);
    if (!question) return;
    const { version, resolve, reject } = question;
    if (reply.type === 'plan') {
      // Asked again after a lost worker, the first plans come a second time.
      if (++question.got <= question.given) return;
      question.given = question.got;
      try {
        question.onPlan?.({ ...reply.plan, version });
      } catch (error) {
        drop(reply.id, error);
      }
      return;
    }
    asked.delete(reply.id);
    if (reply.type === 'error') reject(new Error(reply.message));
    else resolve({ ...(reply.type === 'fit' ? reply.answer : reply.plan), version });
  }

  /** Stops a plan and rejects it. */
  function drop(id, error) {
    const { reject } = asked.get(id);
    asked.delete(id);
    post({ type: 'cancel', id });
    reject(error);
  }

  function ask(type, input, { version, onPlan, kind } = {}) {
    return new Promise((resolve, reject) => {
      const id = ++ids;
      // A copy: the page may change its data before the question is asked again.
      // What cannot be copied, such as a function, rejects here.
      const message = structuredClone({ type, id, input, kind });
      asked.set(id, { message, version, onPlan, resolve, reject, got: 0, given: 0 });
      post(message);
    });
  }

  function cancel() {
    for (const [id, { message }] of asked) if (message.type === 'plan') drop(id, cancelled());
  }

  try {
    worker = startWorker();
  } catch (error) {
    console.warn(error);
  }
  if (worker) {
    worker.onmessage = (event) => receive(event.data);
    worker.onerror = worker.onmessageerror = giveUp;
    timer = setTimeout(giveUp, startTimeout);
    // In the page the warm-up would only be in the way, so only a worker has it.
    idle(() => {
      if (worker && !ids) worker.postMessage({ type: 'warm' });
    });
  }

  return {
    /** Resolves with the last plan; onPlan gets every better one as soon as it exists. */
    plan(input, { onPlan, kind = 'planEvening', version } = {}) {
      cancel();
      return ask('plan', input, { onPlan, kind, version });
    },
    /** The answer of fitGroup; during a plan it comes at the next pause. */
    fit: (input, { version } = {}) => ask('fit', input, { version }),
    cancel,
  };
}
