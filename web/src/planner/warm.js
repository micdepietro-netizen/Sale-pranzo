// The parts of the engine, then a few small plans and questions, so that a new
// worker is not slow at the first real one. Nothing of them is kept. The first
// run of a part costs most: each step brings in few new ones, so that a request
// waits little for the step that goes on.
import { analyze } from '../checks/analyze.js';
import { fit, otherTimes } from '../engine/insert.js';
import { planEvening } from '../engine/plan.js';
import { Space } from '../engine/space.js';
import { checkEvening } from '../evening/check.js';
import { buildFloor } from '../plan/floor.js';
import { DEFAULT_SPACING } from '../state/defaults.js';

const EVENINGS = [[2], [4, 4], [12, 4, 2]];

const booking = (id, people, t = '20:00') => ({ id, n: 'warm', p: people, t, d: 90, r: '', sh: 'A' });

const table = (fields) => ({ sh: 'I', k: 1, a: 0, rot: 0, mir: 0, h: [1, 1], in: 1, p: null, ...fields });

/** Yields between two steps, where it can be stopped. */
export function* warmUp() {
  const p = { ...DEFAULT_SPACING };
  const floor = buildFloor(p);
  const sim = { open: '19:30', reset: 20 };
  const inputOf = (reservations, stock = 14) => ({
    reservations,
    tables: [],
    env: { p, floor, zones: [], order: 'QRS', resById: (id) => reservations.find((r) => r.id === id) },
    sim,
    limits: { stock, maxMoves: null },
    work: 5000,
    seed: 0,
  });
  const done = { plans: 0, fitted: 0, refused: 0 };
  // As the page asks: the first answer, and the other times when there is no place.
  function* ask(tables, group, input) {
    const found = fit(tables, group, input, { times: false }).tables;
    done[found ? 'fitted' : 'refused']++;
    if (found) return;
    yield;
    yield* otherTimes(tables, group, input);
  }
  const alone = inputOf([booking(1, 2)]);
  const some = [table({ x: 1100, y: 200 }), table({ x: 1400, y: 200, k: 2 }), table({ x: 1600, y: 800 })];
  yield;
  analyze(some.slice(0, 1), alone.env);
  yield;
  analyze(some, alone.env);
  yield;
  new Space(alone.env, null);
  yield;
  checkEvening(some.slice(0, 1), alone.reservations, alone.env, sim, alone.limits);
  yield;
  // Without stock nothing fits, and the other times are tried too.
  yield* ask([], booking(2, 2), inputOf([], 0));
  yield;
  yield* ask([], booking(2, 2), inputOf([]));
  for (const sizes of EVENINGS) {
    const input = inputOf(sizes.map((people, i) => booking(i + 1, people, i % 2 ? '21:30' : '20:00')));
    const run = planEvening(input);
    let step = run.next();
    for (; !step.done; step = run.next()) yield;
    done.plans++;
    yield;
    yield* ask(step.value.tables, booking(0, 4, '20:30'), input);
    yield;
  }
  return done;
}
