import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitGroup } from '../../src/engine/insert.js';
import { redoEvening, updateEvening } from '../../src/engine/keep.js';
import { alternatives } from '../../src/engine/other.js';
import { planEvening, solve } from '../../src/engine/plan.js';
import { checkEvening } from '../../src/evening/check.js';
import { movesList } from '../../src/evening/movelist.js';
import { tableStates } from '../../src/evening/states.js';
import { standsAt } from '../../src/evening/timeline.js';
import { modulesOf } from '../../src/tables/shape.js';
import { makeEnv, table } from '../helpers.js';
import { SIM, assertClean, four, group, inputFor, own, sorted, spot, stocked } from './insert.kit.js';

const modules = (tables, at) => tables.filter((t) => standsAt(t, at)).reduce((n, t) => n + modulesOf(t).length, 0);
const at = (now) => ({ ...SIM, now });

// Two couples now at their tables, one booked for later, and a free table.
const evening = () => {
  const reservations = [
    group(1, 2, '19:30', { d: 60 }),
    group(2, 2, '20:00', { d: 120 }),
    group(3, 2, '21:30', { d: 60 }),
  ];
  const tables = [
    table({ x: 1600, y: 800, p: 1 }),
    table({ x: 1850, y: 800, p: 2 }),
    table({ x: 2100, y: 800, p: null }),
  ];
  return { reservations, tables };
};

test('during service the tables of the groups at them stay', () => {
  const { reservations, tables } = evening();
  const input = inputFor(reservations, { tables, now: 1215 });
  const before = structuredClone(tables);
  const { best } = solve(input);
  assert.deepEqual(tables, before);
  assert.deepEqual(best.missing, []);
  for (const id of [1, 2]) {
    assert.deepEqual([own(best.tables, id)[0].x, own(best.tables, id)[0].y], [tables[id - 1].x, tables[id - 1].y]);
  }
  for (const minute of [1170, 1215, 1290, 1400]) assert.ok(modules(best.tables, minute) <= 3, `at ${minute}`);
  assert.deepEqual(checkEvening(best.tables, reservations, input.env, at(1215), input.limits).warnings, []);
  assert.deepEqual(solve(input).best, best);
});

test('a group gone is not planned and never missing', () => {
  const reservations = [group(1, 4, '19:30', { d: 60, left: 1200 }), group(2, 2, '21:00')];
  for (const now of [1150, 1215]) {
    const { best } = solve(inputFor(reservations, { now }));
    assert.deepEqual([own(best.tables, 1), best.missing], [[], []], `at ${now}`);
    assert.ok(own(best.tables, 2).length, `at ${now}`);
  }
});

test('before the opening a group marked as arrived keeps its place and new tables still come in', () => {
  const reservations = [group(1, 2, '19:30', { arr: 1150 }), group(2, 2, '19:30')];
  const tables = [table({ x: 1600, y: 800, p: 1 })];
  const input = inputFor(reservations, { tables, now: 1160 });
  const plans = [...planEvening(input)].filter(Boolean);
  const { best } = solve(input);
  assert.ok(plans.every((plan) => plan.tables.every((t) => !t.lock && !t.lent)));
  assert.deepEqual([own(best.tables, 1)[0].x, own(best.tables, 1)[0].y], [1600, 800]);
  assert.ok(own(best.tables, 2).length);
  assertClean(best.tables, reservations, input);
});

test('during service fitGroup brings no table beyond the stock and offers no past time', () => {
  const reservations = [group(1, 4, '19:30', { d: 120 })];
  const tables = [table({ x: 1600, y: 800, k: 2, h: [0, 0], p: 1 })];
  const asked = group(2, 4, '20:30');
  assert.ok(fitGroup(tables, asked, inputFor(reservations, { tables, now: 1225 })).tables);
  const out = fitGroup(tables, asked, inputFor(reservations, { tables, now: 1225, ...stocked(2) }));
  assert.equal(out.tables, null);
  assert.ok(
    out.times.every((t) => t >= '20:25'),
    String(out.times),
  );
});

test('a group at its table is never given another one', () => {
  const { reservations, tables } = evening();
  const out = fitGroup(tables, { ...reservations[0], p: 30 }, inputFor(reservations, { now: 1180 }));
  assert.deepEqual(out, { tables: null, times: [] });
});

test('tables join only from the present minute on', () => {
  const reservations = [group(1, 4, '19:30', { d: 60 }), group(2, 4, '19:30', { d: 60 })];
  const tables = [table({ x: 1600, y: 800, p: 1 }), table({ x: 1760, y: 800, p: 2 })];
  const out = fitGroup(tables, group(3, 6, '21:30'), inputFor(reservations, { tables, now: 1270 }));
  assert.ok(out.tables);
  const changes = out.tables.flatMap((t) => [t.s, t.e]).filter((m) => m !== undefined);
  assert.ok(changes.length && changes.every((m) => m >= 1270), String(changes));
});

test('a group whose table was still to be set up is seated again', () => {
  const reservations = [group(1, 4, '21:00')];
  // Its table was planned to appear later: during service that never happens.
  const tables = [table({ x: 1600, y: 800, p: null }), table({ x: 1900, y: 800, p: 1, s: 1250 })];
  const { best } = solve(inputFor(reservations, { tables, now: 1200 }));
  assert.deepEqual(best.missing, []);
});

// Eight large groups and the room still empty when the evening is under way.
const LATE = [
  [2, 10, '19:30', 180],
  [3, 9, '21:45', 180],
  [4, 8, '20:45', 150],
  [9, 10, '19:30', 180],
  [11, 10, '19:45', 180],
  [12, 10, '20:30', 180],
  [13, 10, '21:00', 180],
  [14, 16, '22:00', 180],
].map(([id, p, t, d]) => group(id, p, t, { d }));
const DATED = { open: '19:00', reset: 20, date: '2026-12-25' };

function late(now, fields) {
  const env = makeEnv({ zones: [[75, 75, 210, 440]] }, LATE);
  return inputFor(LATE, { env, sim: DATED, now, ...stocked(70), ...fields });
}

/** Every group seated, nothing said, and no table set up at a minute already past. */
function assertArranged(plan, input, now) {
  assert.deepEqual(plan.missing, []);
  const seated = new Set(plan.tables.map((t) => t.p));
  assert.ok(input.reservations.every((r) => seated.has(r.id)));
  assert.deepEqual(checkEvening(plan.tables, input.reservations, input.env, at(now), input.limits).warnings, []);
  assert.ok(plan.tables.every((t) => t.s === undefined || t.s >= now));
}

test('until a group has a table the room is arranged as before the opening, at any hour', () => {
  const early = solve(late(1139)).best;
  assertArranged(early, late(1139), 1139);
  for (const now of [1140, 1215]) {
    const input = late(now);
    const { best } = solve(input);
    assertArranged(best, input, now);
    assert.equal(best.people, 83);
  }
  const undated = late(null, { sim: { open: '19:00', reset: 20 } });
  assert.equal(solve(undated).best.people, 83);
});

test('with no group at a table, free tables may change and fixed ones stay', () => {
  const spare = table({ x: 1600, y: 800 });
  const fixed = table({ x: 1850, y: 800, lock: true });
  const input = late(1215, { tables: [spare, fixed] });
  const { best } = solve(input);
  assertArranged(best, input, 1215);
  assert.deepEqual(spot(best.tables.find((t) => t.lock)), [1850, 800]);
});

test('a group past its end and never marked is not planned', () => {
  const { best } = solve(late(1351));
  const seated = new Set(best.tables.map((t) => t.p));
  assert.deepEqual(
    LATE.filter((r) => !seated.has(r.id)).map((r) => r.id),
    [2, 9],
  );
  assert.deepEqual(best.missing, []);
});

// One couple at its table and another coming, after the opening.
const COUPLE = [group(1, 2, '20:30')];
const SET = [table({ x: 1600, y: 800, p: 1 })];
const newcomer = group(2, 2, '21:00');
const room = (fields) => inputFor(COUPLE, { tables: SET, now: 1215, ...fields });

test('during service a group with no place gets one table more, and nothing else changes', () => {
  const out = fitGroup(SET, newcomer, room());
  assert.equal(out.tables.length, 2);
  assert.deepEqual(out.tables[0], SET[0]);
  assert.equal(out.tables[1].p, 2);
  assert.equal(out.tables[1].s, undefined);
  assertClean(out.tables, [...COUPLE, newcomer], room());
  const none = fitGroup(SET, newcomer, room(stocked(1)));
  assert.equal(none.tables, null);
});

test('during service a free table is used before one is carried in', () => {
  const tables = [...SET, table({ x: 1900, y: 800 })];
  const out = fitGroup(tables, newcomer, room({ tables }));
  assert.equal(out.tables.length, 2);
  assert.deepEqual(spot(out.tables.find((t) => t.p === 2)), [1900, 800]);
});

test('during service a group that is not divided gets no more than one table from storage', () => {
  const asked = group(2, 30, '21:00');
  assert.ok(fitGroup(SET, asked, inputFor(COUPLE, { tables: SET })).tables);
  assert.equal(fitGroup(SET, asked, room()).tables, null);
});

test('a table from storage during service says when it was asked for', () => {
  const marks = (tables) => tables.filter((t) => t.p === 2).map((t) => t.brought);
  const asked = group(2, 30, '21:00');
  const before = fitGroup(SET, asked, inputFor(COUPLE, { tables: SET }));
  assert.ok(marks(before.tables).every((m) => m === undefined));
  const carried = fitGroup([SET[0]], group(2, 2, '21:00'), room({ tables: [SET[0]] }));
  assert.deepEqual(marks(carried.tables), [room().now]);
  assert.equal(carried.tables.filter((t) => t.brought !== undefined).length, 1);
});

test('a table from storage not yet carried keeps its row through the plans made again', () => {
  const reservations = [group(1, 2, '19:30', { arr: 1170, d: 240 }), group(2, 2, '21:00')];
  const first = [table({ x: 1600, y: 800, p: 1 })];
  const input = (tables, now, res = reservations) => inputFor(res, { tables, now });
  const { tables } = fitGroup(first, reservations[1], input(first, 1215));
  const rows = (list, res = reservations) =>
    movesList(list, res, makeEnv({}, res), at(1225), { now: 1225 })
      .filter((e) => e.kind === 'bring')
      .map((e) => e.groups[0].id);
  assert.deepEqual(rows(tables), [2]);
  // It grows, and the engine joins the new table with a free one.
  const extra = table({ x: tables[1].x + 80, y: tables[1].y });
  const bigger = [reservations[0], group(2, 5, '21:00')];
  const joined = fitGroup([...tables, extra], bigger[1], input([...tables, extra], 1225, bigger));
  assert.ok(joined.tables.some((t) => t.p === 2 && t.s !== undefined));
  assert.deepEqual(rows(joined.tables, bigger), [2]);
  // "Disponi", "Rifai da zero" and "Prova un'altra".
  const last = (steps) => {
    let step = steps.next();
    let found;
    for (; !step.done; step = steps.next()) found = step.value ?? found;
    return step.value ?? found;
  };
  for (const list of [tables, joined.tables]) {
    const res = list === tables ? reservations : bigger;
    assert.deepEqual(rows(last(updateEvening(input(list, 1225, res))).tables, res), [2]);
    assert.deepEqual(rows(last(redoEvening(input(list, 1225, res))).tables, res), [2]);
    const best = solve(input(list, 1225, res)).best;
    assert.deepEqual(rows(best.tables, res), [2]);
    for (const plan of last(alternatives(input(list, 1225, res), best))) assert.deepEqual(rows(plan.tables, res), [2]);
  }
});

test('"Fatto" stays when the place of a table from storage passes to another group', () => {
  const first = group(1, 2, '19:30', { arr: 1170, d: 300 });
  const [later, sooner, last] = [
    ['22:10', 2],
    ['20:30', 3],
    ['20:40', 4],
  ].map(([t, id]) => group(id, 2, t, { d: 60 }));
  const fit = (tables, asked, res, now) => fitGroup(tables, asked, inputFor(res, { tables, now })).tables;
  let tables = fit([table({ x: 1600, y: 800, p: 1 })], later, [first, later], 1215);
  tables = fit(tables, sooner, [first, later, sooner], 1216);
  // "Fatto", then the sooner group cancels and another takes its place.
  tables = tables.map((t) => (t.brought !== undefined && t.s === undefined ? { ...t, carried: true } : t));
  tables = tables.map((t) => (t.p === sooner.id ? { ...t, p: null } : t));
  const res = [first, later, last];
  tables = fit(tables, last, res, 1220);
  const rows = movesList(tables, res, makeEnv({}, res), at(1220), { now: 1220 }).filter((e) => e.kind === 'bring');
  assert.deepEqual(
    rows.map((e) => [e.groups[0].id, e.done]),
    [[last.id, true]],
  );
});

test('during service a divided group gets as many tables as it asked for, those of the room first', () => {
  const asked = group(2, 6, '21:00', { tv: 2 });
  const one = table({ x: 1900, y: 800 });
  const two = table({ x: 2150, y: 800 });
  // How many of them are carried in: none, one or both.
  for (const [spare, carried] of [
    [[], 2],
    [[one], 1],
    [[one, two], 0],
  ]) {
    const tables = [...SET, ...spare];
    const out = fitGroup(tables, asked, room({ tables }));
    assert.equal(own(out.tables, 2).length, 2, `${carried} carried`);
    assert.equal(out.tables.length, tables.length + carried);
    assert.deepEqual(own(out.tables, 1), SET);
    assertClean(out.tables, [...COUPLE, asked], room());
  }
  // One table is left in storage and two are needed.
  assert.equal(fitGroup(SET, asked, room(stocked(2))).tables, null);
  const tables = [...SET, one];
  assert.ok(fitGroup(tables, asked, room({ tables, ...stocked(3) })).tables);
});

test('during service "Disponi" adds a table for who is out and moves nobody', () => {
  const reservations = [...COUPLE, newcomer, group(3, 6, '21:00')];
  const input = inputFor(reservations, { tables: SET, now: 1215 });
  const run = updateEvening(input);
  let step = run.next();
  while (!step.done) step = run.next();
  const { missing, tables, proposal } = step.value;
  assert.deepEqual([missing, proposal], [[], null]);
  assert.deepEqual(own(tables, 1), SET);
  assert.equal(tables.length, 3);
  assertClean(tables, reservations, input);
});

test('during service the largest first are tried too when someone is left out', () => {
  const reservations = [...COUPLE, group(2, 2, '21:00'), group(3, 8, '21:15')];
  const input = inputFor(reservations, { tables: SET, now: 1215, ...stocked(4) });
  const run = updateEvening(input);
  let step = run.next();
  while (!step.done) step = run.next();
  const { missing, tables } = step.value;
  assert.deepEqual(
    missing.map((m) => m.id),
    [2],
  );
  assert.ok(own(tables, 3).length);
  assert.deepEqual(own(tables, 1), SET);
  assertClean(tables, reservations, input);
});

test('the round of the largest first takes no table from who sits now', () => {
  const room = stocked(4);
  const first = fitGroup([], group(1, 2, '20:30', { d: 180 }), inputFor([], room)).tables;
  // The second couple is at the door: marked as arrived, or by the clock alone.
  for (const marks of [{ arr: 1214 }, {}]) {
    const reservations = [group(1, 2, '20:30', { d: 180 }), group(2, 2, '20:15', marks), group(3, 8, '22:00')];
    const run = updateEvening(inputFor(reservations, { tables: first, now: 1215, ...room }));
    let step = run.next();
    while (!step.done) step = run.next();
    const { missing, tables } = step.value;
    assert.ok(own(tables, 2).length, JSON.stringify(marks));
    assert.deepEqual(
      missing.map((m) => m.id),
      [3],
    );
  }
});

test('who has arrived is seated before a larger group still to come', () => {
  const reservations = [...COUPLE, group(2, 2, '21:00', { arr: 1214 }), group(3, 8, '21:15'), group(4, 2, '21:00')];
  const run = updateEvening(inputFor(reservations, { tables: SET, now: 1215, ...stocked(4) }));
  let step = run.next();
  while (!step.done) step = run.next();
  assert.ok(own(step.value.tables, 2).length);
});

test('a group that never came, its time over, gets no place', () => {
  const late = group(2, 4, '19:30', { d: 90 });
  // With a free table in the room and without one.
  for (const tables of [SET, [...SET, four({ x: 1900, p: null })]]) {
    const out = fitGroup(tables, late, inputFor(COUPLE, { tables, now: 1275 }));
    assert.equal(out.tables, null);
    assert.ok(out.times.every((t) => t >= '21:15'));
  }
});

test('who has a table never moves during service, whoever asks', () => {
  const people = [2, 4, 6, 8, 3, 5];
  for (let seed = 0; seed < 12; seed++) {
    const reservations = people.map((_, i) =>
      group(i + 1, people[(i + seed) % people.length], ['20:00', '20:30', '21:00'][(i * 7 + seed) % 3]),
    );
    const first = solve(inputFor(reservations.slice(0, 4))).best.tables;
    const now = 1180 + seed * 15;
    const input = inputFor(reservations, { tables: first, now });
    const run = updateEvening(input);
    let step = run.next();
    while (!step.done) step = run.next();
    const kept = step.value.tables.filter((t) => first.some((f) => f.p === t.p));
    assert.deepEqual(sorted(kept), sorted(first), `seed ${seed}`);
  }
});

// 20:15: a couple on its way, and a group booked at 20:00 that is late, not
// marked arrived and without a table. The stock has no module left to carry.
const COMING = group(1, 2, '20:30');
const TARDY = group(2, 4, '20:00');
const held = table({ x: 1600, y: 800, p: 1 });
/** The four seats that another group left at 19:50, ready at 20:10. */
const freed = () => ({
  reservations: [COMING, group(3, 4, '19:30', { arr: 1170, left: 1190 }), TARDY],
  tables: [held, four({ x: 1900, p: 3 })],
});
const evenings = {
  'a table freed after its time': freed,
  'two free tables to join': () => ({
    reservations: [COMING, { ...TARDY, p: 6 }],
    tables: [held, table({ x: 1900, y: 800 }), table({ x: 2100, y: 800 })],
  }),
  'the free time of a fixed table': () => {
    const { reservations, tables } = freed();
    return { reservations, tables: [held, { ...tables[1], lock: true }] };
  },
};
/** The group asked again with the records it got, the clock at `now`. */
const askedAgain = (tables, reservations, r, now) =>
  fitGroup(tables, r, inputFor(reservations, { tables, now, ...stocked(3) }));
const warningsAt = (tables, reservations, now) =>
  checkEvening(tables, reservations, makeEnv({}, reservations), at(now), stocked(3).limits).warnings.filter((w) =>
    w.includes('pronto'),
  );

for (const [name, made] of Object.entries(evenings)) {
  test(`a group late takes at once ${name}`, () => {
    const { reservations, tables } = made();
    const r = reservations.at(-1);
    const out = fitGroup(tables, r, inputFor(reservations, { tables, now: 1215, ...stocked(3) }));
    assert.ok(out.tables && !out.wall);
    assert.equal(modules(out.tables, 1215), modules(tables, 1215), 'nothing from storage');
    assert.equal(own(out.tables, 2).length, 1);
    assert.deepEqual(own(out.tables, 1), [held]);
    assert.deepEqual(warningsAt(out.tables, reservations, 1215), []);
    // Asked again, also once its time is over, and marked arrived: the same table.
    const arrived = reservations.map((x) => (x.id === 2 ? { ...x, arr: 1216 } : x));
    for (const [now, res] of [
      [1216, reservations],
      [1260, reservations],
      [1325, reservations],
      [1216, arrived],
      [1217, reservations],
    ]) {
      const again = askedAgain(out.tables, res, res.at(-1), now);
      assert.ok(again.tables, `at ${now}`);
      assert.deepEqual(own(again.tables, 2).map(spot), own(out.tables, 2).map(spot), `at ${now}`);
      assert.deepEqual(warningsAt(out.tables, res, now), [], `at ${now}`);
    }
  });
}

test('a group late takes no free table it would still hold when the next group comes', () => {
  // Booked until 22:00 it would leave the table ready at 22:20; sitting down now, at 22:35.
  const reservations = [COMING, group(3, 4, '19:30', { arr: 1170, left: 1190 }), group(4, 4, '22:20'), TARDY];
  const tables = [held, four({ x: 1900, p: 3, e: 1300 }), four({ x: 1900, p: 4, s: 1300 })];
  const out = fitGroup(tables, TARDY, inputFor(reservations, { tables, now: 1215 }));
  assert.equal(own(out.tables, 2).length, 1);
  assert.notEqual(own(out.tables, 2)[0].x, 1900);
  assert.equal(out.tables.length, tables.length + 1, 'one from storage');
  const arrived = [...reservations.slice(0, 3), { ...TARDY, arr: 1216 }];
  assert.deepEqual(warningsAt(out.tables, arrived, 1216), []);
});

test('the table of a group late is shown as its own', () => {
  const { reservations, tables } = freed();
  const out = fitGroup(tables, TARDY, inputFor(reservations, { tables, now: 1215 }));
  const shown = tableStates(out.tables, reservations, makeEnv({}, reservations), at(1215), { at: 1215, now: 1215 });
  const its = shown.filter((s) => s.who?.id === 2);
  assert.deepEqual(
    its.map((s) => spot(out.tables[s.i])),
    [[1900, 800]],
  );
});

test('a group late takes a free table before one against the wall or from storage', () => {
  const { reservations, tables } = freed();
  const out = fitGroup(tables, TARDY, inputFor(reservations, { tables, now: 1215 }));
  assert.equal(modules(out.tables, 1215), modules(tables, 1215));
  assert.equal(own(out.tables, 2)[0].x, 1900);
});

test('"Disponi" gives a group late the free table of the room', () => {
  const { reservations, tables } = freed();
  const run = updateEvening(inputFor(reservations, { tables, now: 1215, ...stocked(3) }));
  let step = run.next();
  while (!step.done) step = run.next();
  assert.deepEqual(step.value.missing, []);
  assert.deepEqual(own(step.value.tables, 2).map(spot), [[1900, 800]]);
  assert.deepEqual(own(step.value.tables, 1), [held]);
});

test('a group late and divided takes the free tables of the room', () => {
  const gone = (id) => group(id, 4, '19:30', { arr: 1170, left: 1190 });
  const reservations = [COMING, gone(3), gone(4), group(2, 8, '20:00', { tv: 2 })];
  const tables = [held, four({ x: 1600, y: 1200, p: 3 }), four({ x: 1900, y: 1200, p: 4 })];
  const out = fitGroup(tables, reservations[3], inputFor(reservations, { tables, now: 1215, ...stocked(5) }));
  assert.equal(own(out.tables, 2).length, 2);
  assert.equal(modules(out.tables, 1215), 5);
});

test('a group late and divided takes one table of the room and one from storage', () => {
  const reservations = [COMING, group(3, 4, '19:30', { arr: 1170, left: 1190 }), group(2, 8, '20:00', { tv: 2 })];
  const tables = [held, four({ x: 1900, p: 3 })];
  const out = fitGroup(tables, reservations[2], inputFor(reservations, { tables, now: 1215, ...stocked(9) }));
  assert.equal(own(out.tables, 2).length, 2);
  assert.equal(own(out.tables, 2).filter((t) => t.brought === 1215).length, 1, 'one from storage, not two');
  assert.equal(own(out.tables, 2).filter((t) => t.x === 1900).length, 1);
  assert.deepEqual(warningsAt(out.tables, reservations, 1215), []);
});

test('a group late and divided keeps a table free until the next group comes', () => {
  // Booked at 20:00 both tables are free in time for those at 22:20, sitting down now they are not.
  const reservations = [COMING, group(4, 4, '22:20'), group(5, 4, '22:20'), group(2, 8, '20:00', { tv: 2 })];
  const tables = [held, four({ x: 1600, y: 1200, p: 4 }), four({ x: 1900, y: 1200, p: 5 })];
  const out = fitGroup(tables, reservations[3], inputFor(reservations, { tables, now: 1215, ...stocked(9) }));
  assert.deepEqual(own(out.tables, 2).map(spot).sort(), [
    [1600, 1200],
    [1900, 1200],
  ]);
});
