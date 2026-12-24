// The one client of the engine in the page, and the question it is asked: the
// evening on screen, as plain data.
import { createPlanner } from '../planner/client.js';
import { ctx } from './context.js';
import { presentMinute } from './moment.js';

let planner = null;

/** Made once, at the start of the page, so that the engine is warm at the first use. */
export const thePlanner = () => (planner ??= createPlanner());

/** The same evening always gets the same answer. */
const SEED = 1;

/** Whether the person has said how many tables there are: no plan is made without. */
export const stockGiven = () => ctx.S.sim.stock != null;

/** The evening on screen as the engine takes it; `more` adds or replaces what a question needs. */
export function question(more = {}) {
  const { p, zones, sim, tables, res } = ctx.S;
  return {
    settings: p,
    zones,
    sim,
    tables,
    reservations: res,
    limits: { stock: sim.stock ?? null, maxMoves: sim.maxMoves ?? null },
    now: presentMinute(),
    seed: SEED,
    ...more,
  };
}
