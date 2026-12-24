// Runs the engine on the messages of the client, in the worker or, without one,
// in the page: the same code, so the same results. A plan goes on in slices with
// a pause between them, where the other messages are read.
import { fitGroup } from '../engine/insert.js';
import { redoEvening, updateEvening } from '../engine/keep.js';
import { alternatives } from '../engine/other.js';
import { planEvening } from '../engine/plan.js';
import { buildFloor } from '../plan/floor.js';
import { warmUp } from './warm.js';

/** The generators a plan can ask for, by name. */
const KINDS = {
  planEvening,
  updateEvening,
  redoEvening,
  // The plan to differ from travels in the input.
  alternatives: ({ plan, ...input }) => alternatives(input, plan),
};

/** Milliseconds of work before a pause. A step of the engine is never cut. */
export const SLICE = 20;

/** Milliseconds without a message after which a plan says that it goes on. */
export const ALIVE = 1000;

/** A turn of the event loop: unlike a timer it is not delayed in a hidden page. */
export const nextTurn = () =>
  new Promise((done) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      done();
    };
    port2.postMessage(null);
  });

/**
 * @param {(reply:object)=>void} send gets {type:'plan'|'done'|'fit'|'error'|'alive', id, ...}
 * @returns {(message:object)=>void} takes {type:'plan'|'fit'|'cancel'|'warm', id, input, kind}
 */
export function createRunner(send, { pause = nextTurn, now = () => performance.now() } = {}) {
  let floor = null;
  let built = '';
  // The id of the plan that goes on.
  let running = null;
  // The warm-up that goes on, stopped by any question.
  let warming = null;
  // When the last message went out.
  let spoke = 0;

  function say(reply) {
    spoke = now();
    send(reply);
  }

  /** The input of the engine, from the plain data of the client. */
  function inputOf({ settings, zones, sim, ...input }) {
    const key = `${!!settings.doors},${!!settings.merge}`;
    if (key !== built) {
      floor = buildFloor(settings);
      built = key;
    }
    const resById = (id) => input.reservations.find((r) => r.id === id);
    return { ...input, sim, env: { p: settings, floor, zones, order: sim.order, resById } };
  }

  async function plan({ id, input, kind }) {
    if (!Object.hasOwn(KINDS, kind)) throw new Error(`unknown kind of plan: ${kind}`);
    const run = KINDS[kind](inputOf(input));
    spoke = now();
    while (running === id) {
      const until = now() + SLICE;
      do {
        const { value, done } = run.next();
        if (done) return say({ type: 'done', id, plan: value });
        if (value) say({ type: 'plan', id, plan: value });
      } while (running === id && now() < until);
      // The engine may work long without a better plan: the client must know.
      if (running === id && now() - spoke >= ALIVE) say({ type: 'alive', id });
      await pause();
    }
  }

  async function warm() {
    const run = (warming = warmUp());
    while (warming === run) {
      const until = now() + SLICE;
      do if (run.next().done) return;
      while (now() < until);
      await pause();
    }
  }

  const failed = (id, error) => say({ type: 'error', id, message: String(error?.message || error) });

  return ({ type, id, input, kind }) => {
    if (type === 'plan' || type === 'fit') warming = null;
    if (type === 'warm') {
      warm().catch((error) => console.warn(error));
    } else if (type === 'cancel') {
      if (running === id) running = null;
    } else if (type === 'plan') {
      running = id;
      plan({ id, input, kind }).catch((error) => failed(id, error));
    } else if (type === 'fit') {
      try {
        const { tables, reservation } = input;
        say({ type: 'fit', id, answer: fitGroup(tables, reservation, inputOf(input)) });
      } catch (error) {
        failed(id, error);
      }
    }
  };
}
