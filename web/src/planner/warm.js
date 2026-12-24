// A few small plans and questions, so that the engine of a new worker is not
// slow at the first real one. Nothing of them is kept.
import { fitGroup } from '../engine/insert.js';
import { planEvening } from '../engine/plan.js';
import { buildFloor } from '../plan/floor.js';
import { DEFAULT_SPACING } from '../state/defaults.js';

const EVENINGS = [
  [2, 4, 6, 3, 8, 2, 5, 4],
  [12, 4, 4, 2, 7, 4],
];

/** Yields between two steps, where it can be stopped. */
export function* warmUp() {
  const p = { ...DEFAULT_SPACING };
  const floor = buildFloor(p);
  const done = { plans: 0, fitted: 0, refused: 0 };
  for (const [seed, sizes] of EVENINGS.entries()) {
    const reservations = sizes.map((people, i) => ({
      id: i + 1,
      n: 'warm',
      p: people,
      t: i % 2 ? '21:30' : '20:00',
      d: 90,
      r: '',
      sh: 'A',
    }));
    const resById = (id) => reservations.find((r) => r.id === id);
    const input = {
      reservations,
      tables: [],
      env: { p, floor, zones: [], order: 'QRS', resById },
      sim: { open: '19:30', reset: 20 },
      limits: { stock: 14, maxMoves: null },
      work: 20000,
      seed,
    };
    const run = planEvening(input);
    let step = run.next();
    for (; !step.done; step = run.next()) yield;
    done.plans++;
    yield;
    // One more group that finds a place, and one that does not: two ways through.
    for (const people of [4, 60]) {
      const group = { id: 0, n: 'warm', p: people, t: '20:30', d: 90, r: '', sh: 'A' };
      if (fitGroup(step.value.tables, group, input).tables) done.fitted++;
      else done.refused++;
      yield;
    }
  }
  return done;
}
