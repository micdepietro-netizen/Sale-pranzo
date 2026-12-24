// The engine for the page, in a worker or, when that cannot be, in the page
// itself in short slices. The page uses only this.
//
// input is plain data: {reservations, tables, settings, zones, sim: {open, reset,
// order}, limits, now, work, seed}; fit and times also take reservation, the one asked.
/* global __PLANNER_WORKER__ */
import { createRunner, nextTurn } from './runner.js';

/** Milliseconds a worker has to say that it is there. */
export const START_TIMEOUT = 10000;

/**
 * Seconds without a message after which a worker with a question waiting is
 * given up. They are counted and not read from a clock, so that a phone that
 * slept does not count the sleep.
 */
export const SILENT = 20;

/** The worker from the code build.mjs puts in the page; null where there is none. */
function blobWorker() {
  const source = typeof __PLANNER_WORKER__ === 'string' ? __PLANNER_WORKER__ : null;
  if (!source) return null;
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  return Object.assign(new Worker(url), { release: () => URL.revokeObjectURL(url) });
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
 * cancelled is rejected with an AbortError. A page makes one client: each one
 * starts a worker, and nothing stops it.
 */
export function createPlanner({ startWorker = blobWorker, startTimeout = START_TIMEOUT, idle = whenIdle } = {}) {
  // The questions not answered yet, by id.
  const asked = new Map();
  let ids = 0;
  let worker = null;
  let timer;
  let runner = null;
  // The questions of the page's own runner, one after the other.
  let turn = Promise.resolve();
  // Ticks each second while the worker owes an answer. Only a message of the
  // worker starts the count again: a new plan in place of one does not.
  let beat;
  let quiet = 0;

  function listen() {
    if (!worker || beat) return;
    beat = setInterval(() => {
      // Stopped by the tick, so that a plan replaced leaves the ticks as they are.
      if (!asked.size) rest();
      else if (++quiet >= SILENT) giveUp();
    }, 1000);
  }

  function rest() {
    clearInterval(beat);
    beat = undefined;
  }

  /** Sends to the worker, or to the runner of the page on a later turn. */
  function post(message) {
    if (worker) return worker.postMessage(message);
    // Copies both ways, as with a worker: what the page does to a plan does not
    // reach the search that goes on.
    runner ??= createRunner((reply) => receive(structuredClone(reply)));
    const copy = structuredClone(message);
    // One chain: the order of turns asked on different channels is not promised.
    turn = turn
      .then(nextTurn)
      .then(() => runner(copy))
      .catch((error) => console.error(error));
  }

  /**
   * The worker is gone or silent: what it had not answered is asked again here.
   * If it was the request that stopped the worker and it does the same to the
   * page, there is no cure.
   */
  function giveUp(event) {
    event?.preventDefault?.();
    if (!worker) return;
    clearTimeout(timer);
    rest();
    worker.release?.();
    worker.terminate();
    worker = null;
    for (const question of asked.values()) {
      question.got = 0;
      post(question.message);
    }
  }

  function receive(reply) {
    quiet = 0;
    if (reply.type === 'ready') {
      worker?.release?.();
      return clearTimeout(timer);
    }
    if (reply.type === 'alive') return;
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
    else {
      const out = reply.type === 'done' ? reply.plan : reply.answer;
      // There may be nothing to say: no other time is looked for.
      resolve(out && { ...out, version });
    }
  }

  /** Stops a plan and rejects it. */
  function drop(id, error) {
    const question = asked.get(id);
    // Cancelled or replaced by onPlan before it threw, and already rejected.
    if (!question) return console.error(error);
    asked.delete(id);
    post({ type: 'cancel', id });
    question.reject(error);
  }

  function ask(type, input, { version, onPlan, kind, signal } = {}) {
    return new Promise((resolve, reject) => {
      const id = ++ids;
      // A copy: the page may change its data before the question is asked again.
      // What cannot be copied, such as a function, rejects here.
      const message = structuredClone({ type, id, input, kind });
      asked.set(id, { message, version, onPlan, resolve, reject, got: 0, given: 0 });
      post(message);
      listen();
      signal?.addEventListener('abort', () => asked.has(id) && drop(id, cancelled()));
    });
  }

  /** Stops the questions of one type, rejected with an AbortError. */
  function stop(type) {
    for (const [id, { message }] of asked) if (message.type === type) drop(id, cancelled());
  }

  const cancel = () => stop('plan');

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
    /**
     * Resolves with the last plan; onPlan gets every better one as soon as it
     * exists. signal drops this question alone.
     */
    plan(input, { onPlan, kind = 'planEvening', version, signal } = {}) {
      cancel();
      return ask('plan', input, { onPlan, kind, version, signal });
    },
    /** The answer of fitGroup without the other times; during a plan it comes at the next pause. */
    fit: (input, { version } = {}) => ask('fit', input, { version }),
    /**
     * The other times for the group of fit, as otherTimes returns them, or null;
     * one search at a time, beside a plan.
     */
    times(input, { version } = {}) {
      stop('times');
      return ask('times', input, { version });
    },
    /** Drops the search for other times. */
    dropTimes: () => stop('times'),
    cancel,
  };
}
