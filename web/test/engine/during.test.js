// Tables joined and split during service, in the plan of the evening.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planEvening, solve } from '../../src/engine/plan.js';
import { checkEvening } from '../../src/evening/check.js';
import { interval, moments } from '../../src/evening/timeline.js';
import { lexLess } from '../../src/layout/specs.js';
import { DEFAULT_ZONES } from '../../src/state/defaults.js';
import { geometry, modulesOverlap } from '../../src/tables/geom.js';
import { modulesOf } from '../../src/tables/shape.js';
import { tightEvening } from '../evenings.js';
import { makeEnv, table } from '../helpers.js';

const SIM = { open: '19:30', reset: 20 };
const WORK = 600000;

function inputFor(reservations, limits, fields) {
  const env = makeEnv(fields?.zones ? { zones: fields.zones } : {}, reservations);
  return { reservations, tables: [], env, sim: SIM, limits, work: WORK, seed: 1, ...fields };
}

/** Groups asking for the Saletta: [people, arrival, minutes]. */
const saletta = (...list) => list.map(([p, t, d = 60], i) => ({ id: i + 1, n: `G${i + 1}`, p, t, d, r: 'S', sh: 'A' }));

/** The best plan, verified by the judge of the evening. */
function planned(reservations, limits, fields) {
  const input = inputFor(reservations, limits, fields);
  const { first, best } = solve(input);
  assert.deepEqual(checkEvening(best.tables, reservations, input.env, SIM, limits).warnings, []);
  return { first, best };
}

const absent = (plan, reservations) => plan.missing.map((m) => reservations[m.id - 1].p);
const standing = (tables) => moments(tables).map(({ idx }) => idx.flatMap((i) => modulesOf(tables[i])).length);

// A group of 8 takes three modules: no table of its size is also one for 4, so
// the search cannot seat it after one of them at the same table.
const JOIN = saletta([4, '19:30'], [4, '19:30'], [4, '19:30'], [8, '21:00']);
const THREE = { stock: 3, maxMoves: 4 };

test('free tables are joined for a large group, after a first plan without moves', () => {
  const { first, best } = planned(JOIN, THREE);
  // The first plan is the search alone: the largest group, before the three smaller ones.
  assert.deepEqual([absent(first, JOIN), first.moves], [[4, 4, 4], []]);
  assert.deepEqual([best.missing, best.people, best.moves.length], [[], 20, 2]);
  assert.ok(best.moves.every((m) => m.at === 1250));
  assert.ok(standing(best.tables).every((n) => n <= 3));
  // A plan complete only thanks to moves leaves the search looking for one with fewer.
  assert.ok(best.work >= first.work + WORK, `work ${best.work}`);
});

test('a large table is split for two smaller groups', () => {
  const res = saletta([8, '19:30'], [4, '21:00'], [2, '21:00']);
  const { first, best } = planned(res, THREE);
  assert.deepEqual(absent(first, res), [4, 2]);
  assert.deepEqual([best.missing, best.moves.length], [[], 2]);
});

test('with no moves allowed the large group is missing', () => {
  const { best } = planned(JOIN, { stock: 3, maxMoves: 0 });
  assert.deepEqual([absent(best, JOIN), best.moves], [[8], []]);
});

test('a group still seated keeps its table where it is', () => {
  const res = saletta([4, '19:30', 180], [4, '19:30'], [4, '19:30'], [8, '21:00']);
  const { best } = planned(res, THREE);
  assert.deepEqual([absent(best, res), best.moves], [[8], []]);
});

test('a fixed table is not joined, though a guest may sit on it', () => {
  const fixed = table({ x: 150, y: 150, p: 1, lock: true });
  const { best } = planned(JOIN, THREE, { tables: [fixed] });
  assert.deepEqual([absent(best, JOIN), best.moves], [[8], []]);
  const { e, ...kept } = best.tables[0];
  assert.deepEqual(kept, fixed, `until ${e}`);
});

test('the limit of work also holds for joining tables', () => {
  const res = saletta([8, '19:30'], [4, '21:00'], [2, '21:00']);
  const { best } = planned(res, THREE, { work: 0 });
  assert.deepEqual([absent(best, res), best.moves], [[4, 2], []]);
});

/**
 * Whether the plan holds up, from the records alone: modules owned and never
 * overlapping, a table with the seats for each group all its time, and moves of
 * at most 2 metres that account for every module changing place.
 */
function assertHolds(plan, { reservations, env, limits }) {
  const { tables } = plan;
  const spans = moments(tables);
  for (const { idx } of spans) {
    const modules = idx.map((i) => modulesOf(tables[i]));
    assert.ok(modules.flat().length <= limits.stock, 'within the stock');
    modules.forEach((a, i) => modules.slice(i + 1).forEach((b) => assert.ok(!modulesOverlap(a, b), 'no overlap')));
  }
  const missing = new Set(plan.missing.map((m) => m.id));
  for (const r of reservations) {
    const own = tables.flatMap((t, i) => (t.p === r.id ? [i] : []));
    if (missing.has(r.id)) {
      assert.deepEqual(own, [], r.n);
      continue;
    }
    const { from, ready } = interval(r, SIM);
    assert.ok(own.length, r.n);
    for (const i of own) assert.ok((tables[i].s ?? -Infinity) <= from && (tables[i].e ?? Infinity) >= ready, r.n);
    // The chairs that fit, at every moment of the stay.
    for (const { idx } of spans.filter((s) => s.from < ready && from < s.to)) {
      const geom = geometry(
        idx.map((i) => tables[i]),
        env,
      );
      assert.ok(geom.reduce((s, g, k) => s + (tables[idx[k]].p === r.id ? g.n : 0), 0) >= r.p, `${r.n}: chairs`);
    }
  }
  const corners = ({ idx }) => idx.flatMap((i) => modulesOf(tables[i]).map(([x, y]) => `${x},${y}`));
  spans.slice(1).forEach((span, k) => {
    const [was, is] = [corners(spans[k]), corners(span)];
    assert.equal(is.length, was.length, 'no module appears or vanishes');
    const moves = plan.moves.filter((m) => m.at === span.from);
    assert.deepEqual(moves.map((m) => `${m.to}`).sort(), is.filter((c) => !was.includes(c)).sort());
    assert.deepEqual(moves.map((m) => `${m.from}`).sort(), was.filter((c) => !is.includes(c)).sort());
    for (const { from, to } of moves) assert.ok(Math.hypot(to[0] - from[0], to[1] - from[1]) <= 200);
  });
}

/** Smaller is better, as plans are compared: people, moves. */
const worth = (plan) => [-plan.people, plan.moves.length];

test('random evenings with few tables: every plan yielded holds up, the same every time', () => {
  let joined = 0;
  for (const seed of [1, 7, 14, 32]) {
    const { reservations, stock } = tightEvening(seed);
    const input = inputFor(reservations, { stock, maxMoves: 4 }, { zones: DEFAULT_ZONES });
    const copy = structuredClone([input.reservations, input.tables, input.limits]);
    const run = () => [...planEvening(input)].filter(Boolean);
    const plans = run();
    plans.forEach((plan, i) => {
      assertHolds(plan, input);
      assert.deepEqual(checkEvening(plan.tables, reservations, input.env, SIM, input.limits).warnings, []);
      if (i) assert.ok(!lexLess(worth(plans[i - 1]), worth(plan)), `${seed}: plan ${i} is worse`);
    });
    assert.deepEqual(run(), plans);
    assert.deepEqual([input.reservations, input.tables, input.limits], copy);
    assert.deepEqual(plans[0].moves, []);
    joined += plans.at(-1).moves.length > 0;
  }
  assert.ok(joined > 0, 'tables were joined or split somewhere');
});
