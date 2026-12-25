// Seats chosen by hand belong to their group alone: the engine keeps them with
// it and never seats anybody else that close.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitGroup } from '../../src/engine/insert.js';
import { redoEvening, updateEvening } from '../../src/engine/keep.js';
import { solve } from '../../src/engine/plan.js';
import { Space } from '../../src/engine/space.js';
import { seatsOf } from '../../src/engine/unit.js';
import { plain } from '../../src/tables/sides.js';
import { geometry } from '../../src/tables/geom.js';
import { makeEnv, table } from '../helpers.js';
import { assertClean, group, inputFor, own, seatsOfGroup, spot } from './insert.kit.js';

const SIDES = [11, 11, 0, 0];
/** Nine modules in line with 22 seats by hand: 20 as made. */
const tight = (fields) =>
  table({
    x: 1540,
    y: 900,
    k: 9,
    manual: 1,
    sides: SIDES,
    p: 1,
    of: fields?.p === null ? null : 1,
    lock: true,
    ...fields,
  });
const BIG = group(1, 22, '19:30', { d: 60 });
const chosen = (t) => [...spot(t), t.manual, t.sides];
const KEPT = [1540, 900, 1, SIDES];

const last = (run) => {
  for (let step = run.next(); ; step = run.next()) if (step.done) return step.value;
};

test('"Disponi" and "Rifai" leave a fixed manual table, which serves its 22', () => {
  const reservations = [BIG, group(2, 4, '19:30')];
  const input = inputFor(reservations, { tables: [tight()] });
  for (const run of [updateEvening, redoEvening]) {
    const out = last(run(input));
    assert.deepEqual(out.missing, [], run.name);
    assert.deepEqual(own(out.tables, 1).map(chosen), [KEPT]);
    assert.equal(own(out.tables, 1)[0].lock, true);
    assertClean(out.tables, reservations, input);
  }
  const { best } = solve(input);
  assert.deepEqual(own(best.tables, 1).map(chosen), [KEPT]);
  assert.equal(own(best.tables, 2).length, 1);
});

test('a second group of 22 is not put on it later, one of 18 is, with the normal seats', () => {
  // All the modules there are stand in that table.
  const input = inputFor([BIG], { tables: [tight()], limits: { stock: 9, maxMoves: 0 } });
  for (const d of [group(2, 22, '22:00'), group(2, 21, '22:00')]) {
    assert.equal(fitGroup(input.tables, d, input).tables, null, `${d.p}`);
  }
  const later = group(2, 18, '22:00');
  const out = fitGroup(input.tables, later, input).tables;
  const [mine] = own(out, 2);
  assert.deepEqual([...spot(mine), mine.manual, mine.sides], [1540, 900, undefined, undefined]);
  assert.deepEqual(seatsOf([mine], input.env.p), [20]);
  assert.deepEqual(own(out, 1).map(chosen), [KEPT]);
  assertClean(out, [BIG, later], input);
  // The same when the evening is planned.
  for (const [p, seated] of [
    [18, 1],
    [22, 0],
  ]) {
    const reservations = [BIG, group(2, p, '22:00')];
    const { best } = solve(inputFor(reservations, { tables: [tight()], limits: { stock: 9, maxMoves: 0 } }));
    assert.equal(own(best.tables, 2).length, seated, `${p}`);
    assert.ok(own(best.tables, 2).every((t) => !t.manual));
    assert.deepEqual(own(best.tables, 1).map(chosen), [KEPT]);
  }
});

test('a free manual table is given only with the normal seats', () => {
  const input = inputFor([], { tables: [tight({ p: null })], limits: { stock: 9, maxMoves: 0 } });
  assert.equal(fitGroup(input.tables, group(1, 22, '20:30'), input).tables, null);
  const out = fitGroup(input.tables, group(1, 20, '20:30'), input).tables;
  assert.ok(own(out, 1).every((t) => !t.manual && !t.sides));
  assert.equal(seatsOfGroup(out, 1, input.env), 20);
});

test('asked again for its own group the table keeps its seats, also free of the lock', () => {
  const input = inputFor([BIG], { tables: [tight({ lock: undefined })], limits: { stock: 9, maxMoves: 0 } });
  const out = fitGroup(input.tables, { ...BIG, t: '21:00' }, input).tables;
  assert.deepEqual(own(out, 1).map(chosen), [KEPT]);
  // More people than were chosen do not fit: other tables, with the normal seats.
  const more = fitGroup(input.tables, { ...BIG, p: 23 }, input).tables;
  assert.ok(own(more, 1).length > 1 && own(more, 1).every((t) => !t.manual));
  // In the evening under way the group still to come keeps them too.
  const later = { ...BIG, t: '21:30' };
  const now = inputFor([later, group(2, 2, '19:30')], {
    tables: [tight({ lock: undefined }), table({ x: 1600, y: 1300, p: 2 })],
    now: 1180,
    limits: { stock: 10, maxMoves: 0 },
  });
  const { best } = solve(now);
  assert.deepEqual(best.missing, []);
  assert.deepEqual(own(best.tables, 1).map(chosen), [KEPT]);
});

test('a manual table of a group that moves leaves the seats behind', () => {
  // Without the lock, and nothing asks to keep it: the plan from nothing is normal.
  const input = inputFor([group(1, 4, '20:30')], { tables: [tight({ p: null, lock: undefined })] });
  const { best } = solve(input);
  assert.ok(best.tables.every((t) => !t.manual));
});

test('a neighbour against part of a side takes no chosen seat, against all of it takes them', () => {
  const input = inputFor([BIG, group(2, 2, '19:30', { d: 60 })]);
  const at = (x) => [tight(), table({ x, y: 820, h: [0, 0], p: 2 })];
  assert.equal(seatsOfGroup(at(1700), 1, input.env), 22);
  const all = [tight(), table({ x: 1540, y: 820, k: 9, h: [0, 0], p: 2 })];
  assert.equal(seatsOfGroup(all, 1, input.env), 11);
});

test('a group freed for the question keeps its seats where it stays, others move', () => {
  // As proposeMoves asks: the booking is freed, `held` says what was its own.
  const res = [group(1, 22, '21:00', { d: 60 }), group(2, 4, '21:30', { d: 60 })];
  for (const lock of [true, undefined]) {
    const tables = [tight({ lock, e: 1290 }), table({ x: 1540, y: 900, k: 9, p: 2, s: 1290 })];
    const freed = tables.map((t) => (t.p === 1 ? { ...plain(t), p: null } : t));
    const input = inputFor(res, {
      tables: freed,
      held: tables,
      fromNothing: false,
      limits: { stock: 12, maxMoves: 0 },
    });
    const { proposal } = last(updateEvening(input));
    assert.ok(proposal, String(lock));
    assert.deepEqual(own(proposal.tables, 1).map(chosen), [KEPT]);
    assert.deepEqual(
      proposal.tables.filter((t) => t.p !== 1 && t.sides),
      [],
    );
  }
});

test('a new group is seated also beside a table whose later group has chosen seats', () => {
  // The first group's chairs narrow the aisle already; the second has other seats.
  const base = { x: 1460, y: 1020, k: 6, h: [0, 0], lock: true };
  const res = [group(1, 6, '19:30', { d: 60 }), group(2, 2, '21:30', { d: 60 })];
  const fourth = group(3, 4, '19:30', { r: 'S' });
  const ask = (second) => {
    const tables = [table({ ...base, p: 1, e: 1290 }), table({ ...base, p: 2, s: 1290, ...second })];
    const input = inputFor(res, { tables, limits: { stock: 40, maxMoves: 0 } });
    return fitGroup(input.tables, fourth, input).tables;
  };
  assert.ok(ask({}));
  assert.ok(ask({ manual: 1, sides: [6, 0, 0, 0], of: 2 }));
});

test('the room of the engine has the chosen chairs a wall leaves on a side', () => {
  const env = makeEnv();
  // Six modules with one side partly on a wall.
  const at = table({ x: 1000, y: 460, k: 6, h: [0, 0] });
  const side = geometry([at], env)[0]
    .sides()
    .findIndex((s) => s.free > 0 && s.free < 480);
  assert.ok(side >= 0);
  const own = { ...at, manual: 1, sides: [0, 0, 0, 0].map((n, i) => (i === side ? 2 : n)), of: null };
  assert.equal(geometry([own], env)[0].n, 2);
  const space = new Space(env, null);
  space.add(own);
  const chairs = space.placed[0].rects.reduce((a, [, , w, h]) => a + w * h, 0);
  assert.ok(chairs > 6 * 80 * 80, 'the chairs take room too');
});

test('a group still to come that loses its table leaves a free one without chosen seats', () => {
  const later = group(1, 22, '21:30', { d: 60 });
  const input = inputFor([later], { tables: [tight({ lock: undefined })], now: 1180 });
  const out = solve(input).best.tables;
  assert.ok(out.every((t) => t.p === 1 || t.sides === undefined));
});
