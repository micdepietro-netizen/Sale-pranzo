import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Judge } from '../../src/engine/judge.js';
import { LEAN } from '../../src/engine/lean.js';
import { Places } from '../../src/engine/place.js';
import { DEFAULT_WORK, IDLE_WORK, planEvening, solve } from '../../src/engine/plan.js';
import { scoreOf, single } from '../../src/engine/unit.js';
import { groupOf } from '../../src/engine/chains.js';
import { lexLess } from '../../src/layout/specs.js';
import { checkEvening } from '../../src/evening/check.js';
import { interval, moments } from '../../src/evening/timeline.js';
import { N, cells, prefix, sumR } from '../../src/core/grid.js';
import { reserveAisles } from '../../src/layout/aisles.js';
import { QUADRATA, RETTANGOLARE, SALETTA } from '../../src/plan/rooms.js';
import { DEFAULT_ZONES, SAMPLE_PARTIES } from '../../src/state/defaults.js';
import { geometry } from '../../src/tables/geom.js';
import { roomOfTable } from '../../src/tables/place.js';
import { modulesOf } from '../../src/tables/shape.js';
import { fullEvening, reuseEvening } from '../evenings.js';
import { makeEnv, table } from '../helpers.js';

const SIM = { open: '19:30', reset: 20 };
const LIMITS = { stock: null, maxMoves: 4 };
// Enough to show each rule; the full budget is for the evenings.
const WORK = 600000;

function inputFor(reservations, fields) {
  return {
    reservations,
    tables: [],
    env: makeEnv({ zones: DEFAULT_ZONES }, reservations),
    sim: SIM,
    limits: LIMITS,
    work: WORK,
    seed: 1,
    ...fields,
  };
}

const group = (id, p, fields) => ({ id, n: `G${id}`, t: '20:30', d: 120, p, r: '', sh: 'A', ...fields });

const check = (plan, input) => checkEvening(plan.tables, input.reservations, input.env, SIM, input.limits);

/** Every group of the plan has its seats, on tables of its own while it holds them. */
function assertSeats(plan, input) {
  const geom = geometry(plan.tables, input.env);
  const missing = new Set(plan.missing.map((m) => m.id));
  let people = 0;
  for (const r of input.reservations) {
    const own = plan.tables.flatMap((t, i) => (t.p === r.id ? [i] : []));
    if (missing.has(r.id)) {
      assert.deepEqual(own, [], r.n);
      continue;
    }
    const { from, ready } = interval(r, SIM);
    assert.ok(
      own.every((i) => (plan.tables[i].s ?? -Infinity) <= from && (plan.tables[i].e ?? Infinity) >= ready),
      r.n,
    );
    assert.ok(own.reduce((s, i) => s + geom[i].n, 0) >= r.p, r.n);
    people += r.p;
  }
  assert.equal(plan.people, people);
}

const people = (reservations) => reservations.reduce((s, r) => s + r.p, 0);

/** The tables of the search: those of the groups seated against the wall apart. */
const searched = (plan) => plan.tables.filter((t) => !plan.wall?.includes(t.p));

test('the measured evenings are reproduced', () => {
  const seen = [1, 3, 5].map((seed) => fullEvening(seed).reservations);
  assert.deepEqual(seen.map(people), [146, 147, 149]);
  assert.deepEqual(
    seen.map((r) => r.length),
    [31, 30, 29],
  );
});

test('a full evening is planned with few people left out and no warnings', () => {
  const input = inputFor(fullEvening(1).reservations, { work: DEFAULT_WORK });
  const { first, best } = solve(input);
  const left = best.missing.reduce((s, m) => s + input.reservations.find((r) => r.id === m.id).p, 0);
  assert.ok(left <= 6, `${left} people left out`);
  assert.deepEqual(check(first, input).warnings, []);
  assert.deepEqual(check(best, input).warnings, []);
  assert.deepEqual(best.moves, []);
  assertSeats(best, input);
  assert.ok(best.people >= first.people);
  assert.ok(best.work <= first.work + input.work + 50000, `work ${best.work}`);
});

for (const seed of [1, 2]) {
  test(`everyone has a table when each one is used twice (${seed})`, () => {
    const input = inputFor(reuseEvening(seed).reservations, { work: DEFAULT_WORK });
    const { best } = solve(input);
    assert.deepEqual(best.missing, []);
    assert.deepEqual(check(best, input).warnings, []);
    assertSeats(best, input);
    assert.ok(best.work < input.work, 'stops as soon as everyone is seated');
  });
}

test('the same input gives the same plan, however slow the device', (t) => {
  const input = inputFor(fullEvening(3).reservations);
  const before = solve(input);
  let clock = 0;
  t.mock.method(performance, 'now', () => (clock += 5));
  t.mock.method(Date, 'now', () => (clock += 5));
  assert.deepEqual(solve(input), before);
});

test('every plan yielded is valid and better, with pauses between them', (t) => {
  const input = inputFor(fullEvening(5).reservations, { work: DEFAULT_WORK });
  // The work done each time the search lets go.
  const at = [0];
  const { breathe } = Places.prototype;
  t.mock.method(Places.prototype, 'breathe', function* () {
    for (const pause of breathe.call(this)) {
      at.push(this.work);
      yield pause;
    }
  });
  const plans = [];
  const run = planEvening(input);
  let step = run.next();
  for (; !step.done; step = run.next()) if (step.value) plans.push(step.value);
  at.push(step.value.work);
  const longest = Math.max(...at.slice(1).map((work, i) => work - at[i]));
  assert.ok(longest <= 50000, `${longest} between two pauses`);
  assert.equal(new Set(plans.flatMap((plan) => plan.tables)).size, plans.flatMap((plan) => plan.tables).length);
  assert.ok(plans.length > 1);
  plans.forEach((plan, i) => {
    assert.deepEqual(check(plan, input).warnings, []);
    assertSeats(plan, input);
    if (i) assert.ok(plan.people >= plans[i - 1].people);
  });
});

test('a round stops seating once it has lost more people than were missing', (t) => {
  const input = inputFor(fullEvening(3).reservations, { starts: false });
  const total = people(input.reservations);
  const { seat, take } = Places.prototype;
  // People missing before the round, and those it has failed to seat since.
  let out = Infinity;
  let lost = 0;
  let late = 0;
  t.mock.method(Places.prototype, 'take', function (units) {
    out = total - this.units.flatMap((u) => u.chain.groups).reduce((n, g) => n + g.p, 0);
    lost = 0;
    return take.call(this, units);
  });
  t.mock.method(Places.prototype, 'seat', function* (who, order) {
    if (lost > out) late++;
    const found = yield* seat.call(this, who, order);
    if (!found) lost += who.p;
    return found;
  });
  solve(input);
  assert.equal(late, 0);
});

test('a reservation without a time or people is left out with the reason', () => {
  const input = inputFor([group(1, 4), group(2, 4, { t: '' }), group(3, 0), group(4, 6)]);
  const { best } = solve(input);
  assert.deepEqual(best.missing, [
    { id: 2, why: 'time' },
    { id: 3, why: 'people' },
  ]);
  assertSeats(best, input);
  assert.equal(best.people, 10);
  // Done at once: the two full checks are nearly all the work.
  assert.ok(best.work >= 40000 && best.work < 60000, `work ${best.work}`);
});

test('nothing to plan gives an empty plan', () => {
  const { first, best } = solve(inputFor([]));
  assert.deepEqual([first.tables, best.tables, best.missing, best.people], [[], [], [], 0]);
});

test('a group larger than every room finds no room', () => {
  const input = inputFor([group(1, 400), group(2, 4)]);
  const { best } = solve(input);
  assert.deepEqual(best.missing, [{ id: 1, why: 'room' }]);
  assert.equal(best.people, 4);
});

test('a group too large for the rooms it may use is refused at once', () => {
  const { best } = solve(inputFor([group(1, 60, { r: 'S' }), group(2, 4)], { work: DEFAULT_WORK }));
  assert.deepEqual(best.missing, [{ id: 1, why: 'room' }]);
  assert.ok(best.work < 60000, `work ${best.work}`);
});

test('a group too large for one table is divided, and every group gets the room it asks for', () => {
  const input = inputFor([group(1, 40, { r: 'Q' }), group(2, 4, { r: 'S' })]);
  const { best } = solve(input);
  assert.deepEqual(best.missing, []);
  assert.ok(best.tables.filter((t) => t.p === 1).length > 1);
  for (const t of best.tables) assert.equal(roomOfTable(t, false), t.p === 1 ? QUADRATA : SALETTA);
  assert.deepEqual(check(best, input).warnings, []);
  assertSeats(best, input);
});

test('a table that fits but cannot be reached is taken out again', () => {
  // A passage this wide cannot be kept to every position the search finds.
  const input = inputFor(
    SAMPLE_PARTIES.map((p, i) => group(i + 1, p)),
    { env: makeEnv({ zones: DEFAULT_ZONES, side: 60 }), work: 300000 },
  );
  const { best } = solve(input);
  assert.deepEqual(check(best, input).warnings, []);
  assert.ok(best.people > 40, `${best.people} people`);
});

test('no more modules stand than the restaurant owns', () => {
  const input = inputFor(
    SAMPLE_PARTIES.map((p, i) => group(i + 1, p)),
    { limits: { stock: 5, maxMoves: 4 }, work: 200000 },
  );
  const { best } = solve(input);
  for (const { idx } of moments(best.tables)) {
    assert.ok(idx.reduce((n, i) => n + modulesOf(best.tables[i]).length, 0) <= 5);
  }
  assert.ok(best.tables.length > 0);
  assert.ok(best.missing.every((m) => m.why === 'room'));
  assertSeats(best, input);
});

test('fixed tables stay where they are and keep their groups, even too close to each other', () => {
  const fixed = [table({ x: 1600, y: 800, p: 1, lock: true }), table({ x: 1700, y: 800, p: null, lock: true })];
  const copy = structuredClone(fixed);
  const input = inputFor([group(1, 4), group(2, 4), group(3, 8)], {
    tables: [...fixed, table({ x: 2000, y: 1200, p: 2 })],
  });
  const { best } = solve(input);
  assert.deepEqual(best.tables.slice(0, 2), copy);
  assert.deepEqual(best.missing, []);
  assert.equal(best.people, 16);
  assert.ok(best.tables.slice(2).every((t) => t.p === 2 || t.p === 3));
  const out = check(best, input);
  assert.ok(out.warnings.length > 0);
  assert.ok(out.byTable.slice(2).every((texts) => !texts.length));
});

// One fixed table and no other module to add: whoever is seated is seated on it.
const ONE = { stock: 1, maxMoves: 4 };
const lone = (fields) => table({ x: 1600, y: 800, lock: true, ...fields });

/** A warning without the names of the tables in it. */
const unnamed = (w) => w.replace(/^[SRQ]\d+: /, '').replace(/ (?:[SRQ]\d+|\?)$/, '');

/** Nothing is wrong that the input does not have already. */
function assertNothingNew(plan, input) {
  const had = new Set(check(input, input).warnings.map(unnamed));
  assert.deepEqual(
    check(plan, input).warnings.filter((w) => !had.has(unnamed(w))),
    [],
  );
}

/** The records at the place of the first one, in time order. */
const at = (plan, { x, y }) =>
  plan.tables.filter((t) => t.x === x && t.y === y).sort((a, b) => (a.s ?? -Infinity) - (b.s ?? -Infinity));

/** Who holds the table and when, the fixed records marked. */
const turns = (plan, fixed) => at(plan, fixed).map((t) => [t.p, t.s, t.e, !!t.lock]);

const only = (reservations, tables) => {
  const input = inputFor(reservations, { tables, limits: ONE });
  const { best } = solve(input);
  assertSeats(best, input);
  assertNothingNew(best, input);
  return best;
};

test('a fixed table free all evening is offered, and its record tightened', () => {
  const fixed = lone();
  const best = only([group(1, 4), group(2, 4, { t: '23:00', d: 60 })], [fixed]);
  assert.deepEqual(best.missing, []);
  assert.deepEqual(turns(best, fixed), [
    [null, undefined, 1230, true],
    [1, 1230, 1370, false],
    [2, 1370, undefined, false],
  ]);
});

test('a fixed table is used again after its group, with the time to lay it in between', () => {
  const fixed = lone({ p: 1 });
  const first = group(1, 4, { t: '19:30', d: 60 });
  // Ready again at 20:50.
  const best = only([first, group(2, 4, { t: '20:50' }), group(3, 4, { t: '20:45' })], [fixed]);
  assert.deepEqual(best.missing, [{ id: 3, why: 'room' }]);
  assert.deepEqual(turns(best, fixed), [
    [1, undefined, 1250, true],
    [2, 1250, undefined, false],
  ]);
});

test('a fixed table is used before its group, and between two of its groups', () => {
  const late = lone({ p: 1 });
  const before = only([group(1, 4, { t: '22:00', d: 60 }), group(2, 4, { t: '19:30', d: 60 })], [late]);
  assert.deepEqual(turns(before, late), [
    [2, undefined, 1250, false],
    [1, 1250, undefined, true],
  ]);
  const both = [lone({ p: 1, e: 1260 }), lone({ p: 2, s: 1260 })];
  const between = only(
    [group(1, 4, { t: '19:00', d: 60 }), group(2, 4, { t: '23:00', d: 60 }), group(3, 4, { t: '20:30', d: 90 })],
    both,
  );
  assert.deepEqual(between.missing, []);
  assert.deepEqual(turns(between, both[0]), [
    [1, undefined, 1220, true],
    [3, 1220, 1340, false],
    [2, 1340, undefined, true],
  ]);
});

test('a fixed table that leaves is offered only while it stands', () => {
  const fixed = lone({ e: 1300 });
  const best = only([group(1, 4, { t: '19:30', d: 90 }), group(2, 4, { t: '22:00', d: 60 })], [fixed]);
  assert.deepEqual(best.missing, [{ id: 2, why: 'room' }]);
  assert.deepEqual(turns(best, fixed), [
    [null, undefined, 1170, true],
    [1, 1170, 1300, false],
  ]);
});

test('a fixed table is offered for what it really is: seats, shape, heads, room', () => {
  for (const [fields, wish] of [
    [{}, { p: 7 }],
    [{}, { sh: 'L' }],
    [{ h: [0, 0] }, { cap: 'si' }],
    [{}, { r: 'S' }],
    // A chair against the wall does not fit.
    [{ x: 2225 }, {}],
  ]) {
    const best = only([group(1, 6, wish)], [lone({ k: 2, ...fields })]);
    assert.equal(best.people, 0, JSON.stringify([fields, wish]));
  }
  assert.equal(only([group(1, 6)], [lone({ k: 2 })]).people, 6);
});

test('the guest goes to the smallest fixed table that really takes it', () => {
  // Listed first: tables that would do on paper. The one to choose comes last.
  for (const [size, others, chosen] of [
    [4, [{ y: 1300, k: 3 }], {}],
    // By the wall one chair of the six does not fit.
    [6, [{ x: 2180, y: 1300, k: 2 }], { k: 2 }],
    // Too close to each other: a warning with nobody there.
    [4, [{ y: 1100 }, { x: 1730, y: 1100 }], {}],
  ]) {
    const tables = [...others, chosen].map(lone);
    const input = inputFor([group(1, size)], { tables, limits: { stock: 1, maxMoves: 4 } });
    const { best } = solve(input);
    assert.deepEqual(
      best.tables.filter((t) => t.p === 1).map((t) => t.y),
      [800],
      JSON.stringify(others),
    );
  }
});

test('a fixed table is taken before a new one, and is not counted twice in the stock', () => {
  const fixed = lone();
  for (const stock of [null, 2]) {
    const reservations = stock ? [group(1, 4), group(2, 4)] : [group(1, 4)];
    const input = inputFor(reservations, { tables: [fixed], limits: { stock, maxMoves: 4 } });
    const { first, best } = solve(input);
    assert.deepEqual(best.missing, []);
    assert.equal(at(first, fixed).filter((t) => t.p != null).length, 1);
    assertSeats(best, input);
  }
});

test('a group that asks for two tables takes two fixed ones', () => {
  // The first one is in another room than the other two.
  const fixed = [lone({ x: 1102, y: 300, k: 2 }), lone({ k: 2 }), lone({ k: 2, y: 1100 })];
  const input = inputFor([group(1, 8, { tv: 2 })], { tables: fixed, limits: { stock: 6, maxMoves: 4 } });
  const { best } = solve(input);
  assertSeats(best, input);
  assert.deepEqual(
    best.tables.filter((t) => t.p === 1).map((t) => t.y),
    [800, 1100],
  );
});

test('tables placed by hand on another alignment are used again too', () => {
  const fixed = [lone({ x: 1603, y: 802, k: 2 }), lone({ x: 2011, y: 1193, k: 2 })];
  const input = inputFor(
    [1, 2, 3, 4].map((id) => group(id, 6, { t: id < 3 ? '19:30' : '22:00', d: 90 })),
    { tables: fixed, limits: { stock: 4, maxMoves: 4 } },
  );
  const { best } = solve(input);
  assert.deepEqual(best.missing, []);
  assert.deepEqual(check(best, input).warnings, []);
  assertSeats(best, input);
  for (const t of fixed) assert.equal(at(best, t).filter((r) => r.p != null).length, 2);
});

// Every other record: of each table one group stays and the other is planned again.
for (const seed of [1, 3]) {
  test(`a plan made again after locking half of it seats as many people (${seed})`, () => {
    const { reservations } = reuseEvening(seed);
    const before = solve(inputFor(reservations, { work: DEFAULT_WORK })).best;
    const tables = before.tables.map((t, i) => (i % 2 ? t : { ...t, lock: true }));
    const input = inputFor(reservations, { tables, work: DEFAULT_WORK });
    const { best } = solve(input);
    assert.ok(best.people >= before.people, `${best.people} of ${before.people}`);
    assertNothingNew(best, input);
    assertSeats(best, input);
    // The locked records keep their order; those tied to them stand among them, without lock.
    const kept = best.tables.filter((t) => t.lock);
    tables
      .filter((t) => t.lock)
      .forEach((t, i) => {
        const { s, e, ...rest } = kept[i];
        const { s: s0, e: e0, ...same } = t;
        assert.deepEqual(rest, same, `${s0} ${e0} became ${s} ${e}`);
      });
  });
}

test('a change of group on the same table is not the table leaving', () => {
  const fixed = lone({ p: 1, e: 1250 });
  // Not locked: only their times count. The second one is met through the first.
  const after = [lone({ p: 2, s: 1250, e: 1370, lock: false }), lone({ p: null, s: 1370, e: 1500, lock: false })];
  const first = group(1, 4, { t: '19:30', d: 60 });
  assert.deepEqual(turns(only([first], [fixed, ...after]), fixed), [[1, undefined, 1500, true]]);
  const used = only([first, group(3, 4, { t: '22:00', d: 60 })], [fixed, ...after]);
  assert.deepEqual(turns(used, fixed), [
    [1, undefined, 1250, true],
    [3, 1250, 1500, false],
  ]);
  // Two locked groups with another one between them: the first one covers its time.
  const two = [lone({ p: 1, e: 1250 }), lone({ p: 4, s: 1400 })];
  const between = lone({ p: 2, s: 1250, e: 1400, lock: false });
  const groups = [first, group(4, 4, { t: '23:30', d: 60 })];
  assert.deepEqual(turns(only(groups, [...two, between]), two[0]), [
    [1, undefined, 1400, true],
    [4, 1400, undefined, true],
  ]);
  // And backwards, with no end to the chain.
  const late = lone({ p: 1, s: 1260 });
  const earlier = lone({ p: 2, e: 1260, lock: false });
  const second = group(1, 4, { t: '22:00', d: 60 });
  assert.deepEqual(turns(only([second], [earlier, late]), late), [[1, undefined, undefined, true]]);
});

test('a fixed table that comes with no record before it is offered only from then', () => {
  const fixed = lone({ s: 1260 });
  const reservations = [group(1, 4, { t: '19:30', d: 60 }), group(2, 4, { t: '21:00', d: 60 })];
  assert.deepEqual(only(reservations, [fixed]).missing, [{ id: 1, why: 'room' }]);
  // Touching, but another shape: not the same table. It is set up with the fixed
  // one, so it stays, and whoever comes first sits at it.
  const other = lone({ k: 2, e: 1260, lock: false });
  const input = inputFor(reservations, { tables: [fixed, other], limits: ONE });
  const { best } = solve(input);
  assertNothingNew(best, input);
  assert.deepEqual(best.missing, []);
  assert.deepEqual(turns(best, fixed), [
    [null, undefined, 1170, false],
    [1, 1170, 1260, false],
    [2, 1260, 1340, false],
    [null, 1340, undefined, true],
  ]);
});

test('a stay of no minutes takes no fixed table', () => {
  // Arrived and gone at 20:30, the minute the fixed table is set up or changes group.
  const gone = group(1, 4, { left: 1230 });
  for (const tables of [[lone({ s: 1230 })], [lone({ e: 1230 }), lone({ s: 1230 })]]) {
    const input = inputFor([gone], { tables, sim: { ...SIM, reset: 0 }, limits: ONE });
    const { best } = solve(input);
    assert.deepEqual(best.tables, tables);
    assert.deepEqual(best.missing, [{ id: 1, why: 'room' }]);
  }
});

test('a fixed table is not widened over another one on its place', () => {
  // The times of the fixed records of the plan.
  const times = (...tables) => {
    const { best } = solve(inputFor([], { tables, limits: ONE }));
    return best.tables.map((t) => [t.s, t.e]);
  };
  const before = lone({ e: 1200 });
  const then = lone({ s: 1200, lock: false });
  // Another shape on the same place: another table.
  const other = lone({ k: 2, s: 1400 });
  assert.deepEqual(times(before, then, other), [
    [undefined, 1400],
    [1400, undefined],
  ]);
  const earlier = lone({ k: 2, e: 1200 });
  const gap = lone({ e: 1300, lock: false });
  assert.deepEqual(times(earlier, gap, lone({ s: 1300 })), [
    [undefined, 1200],
    [1200, undefined],
  ]);
  // Both could widen into the same time: only one does.
  assert.deepEqual(times(before, then, other, lone({ k: 2, e: 1400, lock: false })), [
    [undefined, 1400],
    [1400, undefined],
  ]);
});

test('with comfort on fixed tables heads are a preference, not a rule', () => {
  const env = makeEnv({ zones: DEFAULT_ZONES, comfort: 'comodo' });
  const headed = lone({ k: 2 });
  const bare = lone({ k: 2, y: 1100, h: [0, 0] });
  const seat = (tables, wish) => {
    // No module to add: these tables or none.
    const limits = { stock: tables.reduce((n, t) => n + t.k, 0), maxMoves: 4 };
    const input = inputFor([group(1, 4, wish)], { env, tables, limits });
    return solve(input)
      .best.tables.filter((t) => t.p === 1)
      .map((t) => t.y);
  };
  assert.deepEqual(seat([headed, bare]), [1100]);
  assert.deepEqual(seat([headed]), [800]);
  assert.deepEqual(seat([headed], { cap: 'no' }), []);
});

test('a search with nothing that can be placed still ends with a plan', () => {
  const { first, best } = solve(inputFor([group(1, 4)], { limits: { stock: 0, maxMoves: 4 } }));
  assert.deepEqual([first.tables, best.tables, best.missing], [[], [], [{ id: 1, why: 'room' }]]);
});

test('the first plan is finished and proven however little work there is', () => {
  for (const work of [0, 100000]) {
    const input = inputFor(fullEvening(1).reservations, { work });
    const { first, best } = solve(input);
    assert.ok(first.people > 100, `${first.people} people`);
    assert.deepEqual(check(best, input).warnings, []);
    assertSeats(best, input);
    // The limit starts counting once the first plan is there.
    assert.ok(best.work >= first.work + work, `work ${best.work} after ${first.work}`);
    assert.ok(best.work <= first.work + work + 50000, `work ${best.work} after ${first.work}`);
  }
});

test('a search that finds nothing better ends long before the default work', () => {
  // One group can never be placed. Without a number the work is the default one.
  const reservations = [group(1, 4), group(2, 4)];
  for (const work of [undefined, NaN, Infinity]) {
    const { best } = solve(inputFor(reservations, { work, limits: { stock: 1, maxMoves: 4 }, starts: false }));
    assert.ok(best.work >= IDLE_WORK && best.work < IDLE_WORK + 100000, `${work}: ${best.work}`);
  }
});

test('a plan says which fixed tables move during service', () => {
  // Three groups of 4, then 8 on two of their tables joined.
  const reservations = [1, 2, 3].map((id) => group(id, 4, { t: '19:30', d: 60 }));
  reservations.push(group(4, 8, { t: '21:00', d: 60 }));
  const limits = { stock: 3, maxMoves: 4 };
  const made = solve(inputFor(reservations, { limits })).best;
  assert.equal(made.moves.length, 2);
  const tables = made.tables.map((t) => ({ ...t, lock: true }));
  const input = inputFor(reservations, { tables, limits });
  const { first, best } = solve(input);
  for (const plan of [first, best]) {
    assert.deepEqual([plan.missing, plan.moves.length], [[], 2]);
    assert.deepEqual(plan.moves, check(plan, input).moves);
  }
});

test('one aisle is kept for the whole room: no table of any plan stands on it', () => {
  const input = inputFor(fullEvening(3).reservations, { work: DEFAULT_WORK });
  const aisle = prefix(reserveAisles(input.env, LEAN));
  const { first, best } = solve(input);
  for (const t of [...first.tables, ...best.tables]) {
    for (const module of modulesOf(t)) assert.equal(sumR(aisle, module), 0, `${t.x},${t.y}`);
  }
});

test('a warning that names no table goes back to the last accepted arrangement', (t) => {
  const { analyze: faults } = Judge.prototype;
  // After the first plan every arrangement is said to block a way.
  let calls = 0;
  let taken = 0;
  t.mock.method(Judge.prototype, 'analyze', function (units) {
    const found = faults.call(this, units);
    return calls++ ? { bad: [], about: this.about() } : found;
  });
  t.mock.method(Judge.prototype, 'nearest', () => taken++);
  const input = inputFor(fullEvening(1).reservations, { starts: false });
  const { first, best } = solve(input);
  assert.ok(calls > 1, 'a better arrangement was found');
  assert.equal(taken, 0);
  assert.deepEqual(searched(best), first.tables);
});

test('after going back the search goes on from the accepted arrangement', (t) => {
  const { analyze: faults } = Judge.prototype;
  const { take } = Places.prototype;
  const tablesOf = (units) => units.flatMap((u) => u.tables);
  let accepted;
  let refused = false;
  let checked = 0;
  t.mock.method(Judge.prototype, 'analyze', function (units) {
    const found = faults.call(this, units);
    if (!accepted) {
      accepted = tablesOf(units);
      return found;
    }
    refused = true;
    return { bad: [], about: this.about() };
  });
  t.mock.method(Places.prototype, 'take', function (units) {
    if (refused) {
      assert.deepEqual(new Set(tablesOf(this.units)), new Set(accepted));
      refused = false;
      checked++;
    }
    return take.call(this, units);
  });
  solve(inputFor(fullEvening(1).reservations, { starts: false }));
  assert.ok(checked > 0);
});

test('cleaning stops as soon as the arrangement cannot win', (t) => {
  const { analyze: faults } = Judge.prototype;
  let first;
  let calls = 0;
  t.mock.method(Judge.prototype, 'analyze', function (units) {
    const score = scoreOf(units, this.env.p);
    const found = faults.call(this, units);
    if (!first) {
      first = score;
      return found;
    }
    calls++;
    assert.ok(lexLess(score, first), 'only what can still win is analyzed');
    // Every unit is at fault: without them the arrangement is worse than the accepted one.
    return { bad: [...units], about: null };
  });
  const input = inputFor(fullEvening(1).reservations, { starts: false });
  const { first: plan, best } = solve(input);
  assert.ok(calls > 0);
  assert.deepEqual(searched(best), plan.tables);
});

test('in the first plan the unit nearest to what is wrong is given up', (t) => {
  const { analyze: faults } = Judge.prototype;
  let calls = 0;
  let before;
  // The first arrangement is said to block the way to a corner of the Quadrata.
  const corner = { cells: new Uint8Array(N), rooms: [QUADRATA] };
  cells([2250, 1470, 90, 90], (c) => (corner.cells[c] = 1));
  t.mock.method(Judge.prototype, 'analyze', function (units) {
    const found = faults.call(this, units);
    if (calls++) return found;
    before = units.flatMap((u) => u.tables);
    return { bad: [], about: corner };
  });
  const input = inputFor(fullEvening(1).reservations, { work: 0 });
  const { first } = solve(input);
  const far = (table) => Math.hypot(table.x - 2295, table.y - 1515);
  const nearest = [...before].sort((a, b) => far(a) - far(b))[0];
  const kept = first.tables.map((table) => `${table.x},${table.y}`);
  assert.ok(!kept.includes(`${nearest.x},${nearest.y}`));
  assert.equal(new Set(kept).size, before.length - 1);
});

// A table that changes place while dinner goes on, and one that is taken away.
const changing = [
  table({ x: 1462, y: 700, lock: true, e: 1250 }),
  table({ x: 1462, y: 860, lock: true, s: 1250 }),
  table({ x: 2257, y: 1475, lock: true, e: 1200 }),
];

test('a plan the judge refuses gives up the tables it names', (t) => {
  const { accepts } = Judge.prototype;
  t.mock.method(Judge.prototype, 'accepts', function (units, records) {
    const named = units.filter((u) => u.chain.groups.some((g) => g.id === 1));
    return named.length ? { ok: false, bad: named } : accepts.call(this, units, records);
  });
  const input = inputFor([group(1, 4), group(2, 4), group(3, 30)], { tables: changing, work: 100000 });
  const { best } = solve(input);
  // The search gave the group up: only the wall, after it, has a table for it.
  assert.deepEqual(best.missing, []);
  assert.deepEqual(best.wall, [1]);
  assert.equal(best.people, 38);
});

// Evenings with fixed tables that leave at 20:30 (e) or come then (s), on which
// the whole plan is refused for a warning that names no table.
const REFUSED = [
  {
    parties: '5R 2R 2 5 6 6 5 6 9 4R 5 6',
    tables: '1382,270,4,0,s 1172,295,2,1,s 2012,545,1,1,e 1992,280,3,0,s 1837,370,2,0,e',
    least: 54,
  },
  { parties: '3R 6 7 8R 6 3R 6R 3 7R 9R 6R 9R', tables: '1282,1015,3,1,s 1372,1030,4,1,e', least: 61 },
];

for (const { parties, tables, least } of REFUSED) {
  test(`a plan refused without naming a table loses as little as needed (${least})`, () => {
    const reservations = parties
      .split(' ')
      .map((party, i) => group(i + 1, parseInt(party), { d: 90, r: party.endsWith('R') ? 'R' : '' }));
    const fixed = tables.split(' ').map((text) => {
      const [x, y, k, rot, when] = text.split(',');
      return table({ x: +x, y: +y, k: +k, rot: +rot, lock: true, [when]: 1230 });
    });
    const input = inputFor(reservations, { tables: fixed });
    const { first, best } = solve(input);
    assert.ok(best.people >= least, `${first.people} then ${best.people} people`);
    const alone = checkEvening(fixed, reservations, input.env, SIM, LIMITS);
    assert.deepEqual(
      check(best, input).general.filter((w) => !alone.general.includes(w)),
      [],
    );
  });
}

test('fixed tables that come and go during the evening are kept as they are', () => {
  const input = inputFor(fullEvening(1).reservations, { tables: changing, work: DEFAULT_WORK });
  const alone = checkEvening(changing, input.reservations, input.env, SIM, LIMITS);
  const plans = [...planEvening(input)].filter(Boolean);
  assert.ok(plans.length > 1);
  assert.equal(new Set(plans.flatMap((plan) => plan.tables.slice(0, 3))).size, 3 * plans.length, 'records of its own');
  for (const plan of [plans[0], plans.at(-1)]) {
    assert.deepEqual(plan.tables.slice(0, 3), changing);
    assert.ok(plan.people > 100);
    assert.deepEqual(
      check(plan, input).general.filter((w) => !alone.general.includes(w)),
      [],
    );
  }
});

/** Seats the groups one after the other and returns the units. */
function seated(reservations, spacing) {
  const env = makeEnv({ zones: DEFAULT_ZONES, ...spacing }, reservations);
  const places = new Places(env, [], null);
  for (const r of reservations) [...places.seat(groupOf(r, SIM), 0)];
  return places.units;
}

test('a search that failed is not repeated until a table is taken out', (t) => {
  const places = new Places(makeEnv({ zones: DEFAULT_ZONES }), [], null);
  const seat = (id) => [...places.seat(groupOf(group(id, 8, { r: 'S' }), SIM), 0)].length >= 0;
  const find = t.mock.method(places.space, 'find');
  let id = 1;
  for (let before = -1; before < places.units.length; id++) {
    before = places.units.length;
    seat(id);
  }
  find.mock.resetCalls();
  const work = places.work;
  seat(id);
  assert.deepEqual([find.mock.callCount(), places.work], [0, work]);
  places.take([places.units[0]]);
  seat(id);
  assert.ok(find.mock.callCount() > 0);
});

test('a group shares a table only if the one standing has its seats and is in its room', () => {
  const early = group(1, 4, { t: '19:00', d: 60 });
  assert.equal(seated([early, group(2, 4)]).length, 1);
  assert.equal(seated([early, group(2, 5)]).length, 2, 'seats');
  const units = seated([early, group(2, 4, { r: 'S' })]);
  assert.deepEqual(
    units.map((u) => roomOfTable(u.tables[0], false)),
    [QUADRATA, SALETTA],
  );
});

test('the rooms joined to the requested one take what does not fit in it', () => {
  for (const [spacing, room, rooms, people] of [
    [{ merge: true }, 'S', [SALETTA, RETTANGOLARE], 60],
    [{ doors: true }, 'R', [RETTANGOLARE, QUADRATA], 100],
  ]) {
    const input = inputFor([group(1, people, { r: room })], {
      env: makeEnv({ zones: DEFAULT_ZONES, ...spacing }),
    });
    const { best } = solve(input);
    assert.deepEqual(best.missing, [], room);
    const used = new Set(best.tables.map((t) => roomOfTable(t, !!spacing.merge)));
    assert.ok([...used].every((r) => rooms.includes(r)) && used.size > 1, `${room}: ${[...used]}`);
  }
});

test('a group larger than a row of the Quadrata is divided over more rows', () => {
  const { best } = solve(inputFor([group(1, 24, { r: 'Q', sh: 'L' })]));
  assert.deepEqual(best.missing, []);
  assert.ok(best.tables.length > 1);
});

test('plans with doors open or rooms merged are valid', () => {
  for (const spacing of [{ doors: true }, { merge: true }]) {
    const { reservations } = fullEvening(1);
    const input = inputFor(reservations, { env: makeEnv({ zones: DEFAULT_ZONES, ...spacing }, reservations) });
    const { best } = solve(input);
    assert.ok(best.people > 120);
    assert.deepEqual(check(best, input).warnings, []);
    assertSeats(best, input);
  }
});

test('of two arrangements with the same people the one with fewer empty seats is better', () => {
  const { p } = makeEnv();
  const unit = (people, k) => ({
    chain: single({ id: 1, p: people, tv: 1 }),
    tables: [table({ x: 1600, y: 800, k })],
  });
  assert.ok(lexLess(scoreOf([unit(4, 1)], p), scoreOf([unit(4, 2)], p)));
  assert.ok(lexLess(scoreOf([unit(5, 2)], p), scoreOf([unit(4, 1)], p)), 'people first');
});

const freeze = (value) => {
  if (value && typeof value === 'object' && !ArrayBuffer.isView(value))
    Object.values(Object.freeze(value)).forEach(freeze);
  return value;
};

test('the input is not changed, and the plans share nothing with it', () => {
  const input = inputFor([group(1, 4), group(2, 8)], { tables: [table({ x: 1600, y: 800, p: 1, lock: true })] });
  freeze([input.reservations, input.tables, input.env.p, input.env.zones, input.sim, input.limits]);
  const { first, best } = solve(input);
  assert.deepEqual(best.tables[0], input.tables[0]);
  assert.notEqual(best.tables[0], input.tables[0]);
  assert.notEqual(best.tables[0], first.tables[0]);
});

test('reservations and fixed tables edited while the search pauses do not reach it', () => {
  const fields = () => ({ tables: [table({ x: 1600, y: 800, lock: true })] });
  const input = inputFor(fullEvening(1).reservations, fields());
  const expected = solve(inputFor(fullEvening(1).reservations, fields())).best;
  const run = planEvening(input);
  let step = run.next();
  for (const r of input.reservations) r.p += 3;
  input.tables[0].x += 300;
  for (; !step.done; step = run.next());
  assert.deepEqual(step.value, expected);
});

test('a table that closes the door of the Saletta is the one given up', () => {
  const env = makeEnv();
  const judge = new Judge([], [], env, SIM, LIMITS);
  const unit = (x, y) => ({ chain: single({ id: x, p: 4, tv: 1 }), tables: [table({ x, y })] });
  // By the opening: one inside the Saletta, one nearer to it but in the Rettangolare.
  const units = [unit(780, 255), unit(1000, 255), unit(300, 100)];
  // The aisle reaches the Rettangolare and the Quadrata only.
  const main = new Uint8Array(N);
  cells([1100, 300, 50, 50], (c) => (main[c] = 1));
  cells([1700, 900, 50, 50], (c) => (main[c] = 1));
  const about = judge.about([], main);
  assert.deepEqual(about.rooms, [SALETTA]);
  assert.equal(judge.nearest(units, about), units[0]);
  assert.equal(judge.nearest(units.slice(1), about), units[2], 'a unit of that room first');
});
