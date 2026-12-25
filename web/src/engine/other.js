// Other plans to choose from: the same evening planned again with the rooms
// filled in another order, and without the move limit.
import { checkEvening } from '../evening/check.js';
import { placeKey } from '../tables/shape.js';
import { planEvening } from './plan.js';
import { eveningOf } from './verdict.js';

/** The most work of each plan tried, when the input asks for more. */
export const OTHER_WORK = 600000;
/** Plans tried in all. */
export const RUNS = 4;
/** An alternative seats at least this share of the people of the best plan. */
const SHARE = 0.9;

const ORDERS = ['QRS', 'RSQ', 'SQR', 'QSR', 'RQS', 'SRQ'];

const simOf = ({ sim, now }) => (now == null ? sim : { ...sim, now });

function envOf({ env, reservations }) {
  const byId = new Map(reservations.map((r) => [r.id, r]));
  return { ...env, resById: (id) => byId.get(id) };
}

/** Where each seated group sits. */
function sitting(plan, reservations) {
  return new Map(
    reservations.flatMap(({ id }) => {
      const places = new Set(plan.tables.filter((t) => t.p === id).map(placeKey));
      return places.size ? [[id, [...places].sort().join(';')]] : [];
    }),
  );
}

/** Whether two plans differ enough to be a choice: who is left out, or a quarter of the groups elsewhere. */
export function differs(a, b, reservations) {
  const out = (plan) => String(plan.missing.map((m) => m.id).sort((x, y) => x - y));
  if (out(a) !== out(b)) return true;
  const [was, is] = [sitting(a, reservations), sitting(b, reservations)];
  const moved = [...was].filter(([id, place]) => is.has(id) && is.get(id) !== place).length;
  return was.size > 0 && moved * 4 >= was.size;
}

/**
 * Up to 2 plans clearly different from `plan` and from each other. The first one
 * tried ignores the move limit: when it needs more moves than the limit allows it
 * is marked `unlimited`, and checkEvening with the limit says so. There are fewer
 * than 2 when no other is found. At most RUNS plans are made, each with at most
 * OTHER_WORK. One within the move limit that wins over `plan` by the usual
 * comparison (people, moves, divided groups, empty seats) comes first, marked
 * `best`: it is the best plan from then on.
 * @param {object} input as for planEvening
 * @returns {Generator<null,object[]>}
 */
export function* alternatives(input, plan) {
  const found = [];
  const limit = input.limits.maxMoves;
  const work = Math.min(Number.isFinite(input.work) ? input.work : OTHER_WORK, OTHER_WORK);
  const orders = ORDERS.filter((o) => o !== input.env.order);
  const tries = [
    ...(limit == null ? [] : [{ order: input.env.order, maxMoves: null }]),
    ...orders.map((order) => ({ order, maxMoves: limit })),
  ].slice(0, RUNS);
  for (const [i, { order, maxMoves }] of tries.entries()) {
    if (found.length === 2) break;
    const run = planEvening({
      ...input,
      env: { ...input.env, order },
      limits: { ...input.limits, maxMoves },
      seed: input.seed + i + 1,
      work,
      // These are for a choice, not to seat one more.
      starts: false,
    });
    let step = run.next();
    for (; !step.done; step = run.next()) yield null;
    const next = step.value;
    if (next.people < SHARE * plan.people) continue;
    if (![plan, ...found].every((other) => differs(other, next, input.reservations))) continue;
    // The judge itself says whether the limit of the input is passed.
    const over =
      maxMoves === null &&
      checkEvening(next.tables, input.reservations, envOf(input), simOf(input), input.limits).general.some((w) =>
        w.includes(', il limite è '),
      );
    found.push(over ? { ...next, unlimited: true } : next);
  }
  const { better } = eveningOf(input);
  const wins = found.filter((p) => !p.unlimited && better(p, plan));
  if (!wins.length) return found;
  const best = wins.reduce((a, b) => (better(b, a) ? b : a));
  return [{ ...best, best: true }, ...found.filter((p) => p !== best)];
}
