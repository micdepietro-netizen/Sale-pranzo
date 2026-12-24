// The evening built by arrival, on tables joined and split during service.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Places } from '../../src/engine/place.js';
import { IDLE_BEFORE_BUILD, planEvening, solve } from '../../src/engine/plan.js';
import { Search } from '../../src/engine/search.js';
import { checkEvening } from '../../src/evening/check.js';
import { interval, moments } from '../../src/evening/timeline.js';
import { lexLess } from '../../src/layout/specs.js';
import { DEFAULT_ZONES } from '../../src/state/defaults.js';
import { geometry, modulesOverlap } from '../../src/tables/geom.js';
import { modulesOf } from '../../src/tables/shape.js';
import { joinEvening, reuseEvening, tightEvening } from '../evenings.js';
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

// Two modules in the Saletta: the cases of the plan.
const TWO = { stock: 2, maxMoves: 4 };
const JOIN = saletta([4, '19:30'], [4, '19:30'], [6, '21:00']);

test('two tables are joined for a group of 6, after a first plan without moves', () => {
  const { first, best } = planned(JOIN, TWO);
  assert.deepEqual([first.people, first.moves], [10, []]);
  assert.deepEqual([best.missing, best.people], [[], 14]);
  assert.ok(best.moves.length > 0 && best.moves.length <= 2);
  assert.ok(best.moves.every((m) => m.at === 1250));
  assert.ok(standing(best.tables).every((n) => n <= 2));
});

test('a table is split for two groups of 4', () => {
  const res = saletta([6, '19:30'], [4, '21:00'], [4, '21:00']);
  const { best } = planned(res, TWO);
  assert.deepEqual([best.missing, best.people], [[], 14]);
});

test('with no moves allowed, or a first group that stays on, 10 people and nobody moved', () => {
  const stays = (who) => saletta(...[0, 1].map((i) => [4, '19:30', i === who ? 180 : 60]), [6, '21:00']);
  for (const [res, maxMoves] of [
    [JOIN, 0],
    [stays(0), 4],
    [stays(1), 4],
  ]) {
    const { best } = planned(res, { stock: 2, maxMoves });
    assert.deepEqual([best.people, best.moves], [10, []]);
  }
});

test('the guest of a fixed table is seated too, and that table is not joined', () => {
  // A module of its own in the Quadrata, free all evening, for a fourth group.
  const fixed = table({ x: 1800, y: 1000, lock: true });
  const res = [...JOIN, { ...JOIN[0], id: 4, n: 'G4', r: '' }];
  const { first, best } = planned(res, { stock: 3, maxMoves: 4 }, { tables: [fixed] });
  assert.equal(first.people, 14);
  assert.deepEqual([best.missing, best.people], [[], 18]);
  const there = best.tables.filter((t) => t.x === fixed.x && t.y === fixed.y);
  assert.deepEqual(
    there.filter((t) => t.p !== null).map((t) => t.lock),
    [undefined],
  );
  assert.ok(best.moves.every((m) => m.from[0] < 1000 && m.to[0] < 1000));
});

test('building by arrival is bounded by the work of the search', () => {
  const { best } = planned(JOIN, TWO, { work: 0 });
  assert.deepEqual([absent(best, JOIN), best.moves], [[4], []]);
});

// Only a build looks for a ready table, and asks for the size of the group's one.
test('nothing is built with everyone seated, or when no table can be used twice', (t) => {
  const looked = t.mock.method(Search.prototype, 'specOf');
  const seated = planned(saletta([4, '19:30'], [4, '21:00']), TWO).best;
  assert.deepEqual(seated.missing, []);
  const atOnce = planned(saletta([4, '19:30'], [4, '19:30'], [6, '19:30']), TWO).best;
  assert.equal(atOnce.people, 8);
  assert.equal(looked.mock.callCount(), 0);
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

test('with a build to come the rounds give up sooner on finding something better', (t) => {
  // One module: a group of 19:30 stays out, the one of 22:00 uses the table again.
  const res = saletta([4, '19:30'], [4, '19:30'], [4, '22:00']);
  const { specOf } = Search.prototype;
  let built;
  t.mock.method(Search.prototype, 'specOf', function (group) {
    built ??= this.places.work;
    return specOf.call(this, group);
  });
  const { first } = planned(res, { stock: 1, maxMoves: 4 }, { work: undefined });
  const waited = built - first.work;
  assert.ok(waited >= IDLE_BEFORE_BUILD && waited < IDLE_BEFORE_BUILD + 200000, `${waited}`);
});

/** Every plan of a random evening holds up, is no worse than the one before, and comes out the same again. */
function holdsThroughout(reservations, stock, fields) {
  const input = inputFor(reservations, { stock, maxMoves: 4 }, { work: undefined, ...fields });
  const copy = structuredClone([input.reservations, input.tables, input.limits]);
  const run = () => [...planEvening(input)].filter(Boolean);
  const plans = run();
  plans.forEach((plan, i) => {
    assertHolds(plan, input);
    assert.deepEqual(checkEvening(plan.tables, reservations, input.env, SIM, input.limits).warnings, []);
    if (i) assert.ok(!lexLess(worth(plans[i - 1]), worth(plan)), `plan ${i} is worse`);
  });
  assert.deepEqual(run(), plans);
  assert.deepEqual([input.reservations, input.tables, input.limits], copy);
  assert.deepEqual(plans[0].moves, []);
  return plans.at(-1);
}

test('small evenings with a full solution: every plan holds up and few people stay out', () => {
  let out = 0;
  let moved = 0;
  for (const seed of [105, 112]) {
    const { reservations, stock } = joinEvening(seed);
    const best = holdsThroughout(reservations, stock);
    out += reservations.reduce((s, r) => s + r.p, 0) - best.people;
    moved += best.moves.length;
  }
  assert.equal(out, 0);
  assert.ok(moved > 0, 'tables were joined or split');
});

test('an evening with few tables and mixed times, in the zones of the restaurant', () => {
  const { reservations, stock } = tightEvening(14);
  holdsThroughout(reservations, stock, { zones: DEFAULT_ZONES });
});

test('no step of a build passes 50000 units of work', (t) => {
  const { reservations, stock } = joinEvening(101);
  let longest = 0;
  let last = 0;
  const { breathe } = Places.prototype;
  t.mock.method(Places.prototype, 'breathe', function* (least) {
    for (const pause of breathe.call(this, least)) {
      longest = Math.max(longest, this.work - last);
      last = this.work;
      yield pause;
    }
  });
  solve(inputFor(reservations, { stock, maxMoves: 4 }, { work: undefined }));
  assert.ok(longest <= 50000, `${longest}`);
});

// Seed 28: after the build the rounds still find a seat that neither had found.
test('after the build the rounds go on from where they were', () => {
  const { reservations } = reuseEvening(28);
  const env = makeEnv({ zones: DEFAULT_ZONES }, reservations);
  const input = inputFor(reservations, { stock: null, maxMoves: 4 }, { env, work: undefined });
  const { best } = solve(input);
  assert.deepEqual(checkEvening(best.tables, reservations, env, SIM, input.limits).warnings, []);
  const out = reservations.reduce((s, r) => s + r.p, 0) - best.people;
  assert.ok(out <= 2, `${out} people out`);
});
