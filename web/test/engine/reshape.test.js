import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupOf } from '../../src/engine/chains.js';
import { COST, SLIDE_PLACES, cornerKey, joined, slides, turnsBySize } from '../../src/engine/places.js';
import { reshapeFor } from '../../src/engine/reshape.js';
import { Space } from '../../src/engine/space.js';
import { checkEvening } from '../../src/evening/check.js';
import { moments } from '../../src/evening/timeline.js';
import { tableSpecs } from '../../src/layout/specs.js';
import { seeded } from '../../src/reservations/generate.js';
import { modulesOf } from '../../src/tables/shape.js';
import { makeEnv, table } from '../helpers.js';

const SIM = { open: '19:30', reset: 20 };
const NONE = { stock: 2, maxMoves: null };

/** A group asking for the Saletta: [people, arrival, minutes]. */
const groups = (...list) => list.map(([p, t, d = 60], i) => ({ id: i + 1, n: `G${i + 1}`, p, t, d, r: 'S' }));
const at = (x, y, fields) => table({ x, y, ...fields });
// The places the engine gives two tables for 4 in the empty Saletta.
const two = (fields = {}) => [at(150, 150, { p: 1, ...fields }), at(365, 150, { p: 2, ...fields })];

/** reshapeFor for the group of reservation id, on an empty space that must stay empty. */
function reshape(res, id, tables, { limits = NONE, settings = {}, counter = { n: 0 }, maxPerTable } = {}) {
  const env = makeEnv(settings, res);
  const space = new Space(env, 4);
  const input = structuredClone(tables);
  const out = reshapeFor(groupOf(res[id - 1], SIM), tables, { env, sim: SIM, limits, space, counter, maxPerTable });
  assert.equal(space.placed.length, 0, 'the space is left empty');
  assert.deepEqual(tables, input, 'the records are not changed');
  return out;
}

/** The evening has no warning; returns its moves. */
function movesOf(tables, res, limits = NONE, settings = {}) {
  const { warnings, moves } = checkEvening(tables, res, makeEnv(settings, res), SIM, limits);
  assert.deepEqual(warnings, []);
  return moves;
}

const standing = (tables) => moments(tables).map(({ idx }) => idx.flatMap((i) => modulesOf(tables[i])).length);
const tableOf = (tables, id) => tables.filter((t) => t.p === id);

const JOIN = groups([4, '19:30'], [4, '19:30'], [6, '21:00']);

test('two tables for 4 are joined for a group of 6', () => {
  const counter = { n: 0 };
  const out = reshape(JOIN, 3, two(), { counter });
  const [t] = tableOf(out, 3);
  assert.deepEqual([t.x, t.y, t.k, t.s, t.e], [150, 150, 2, 1250, undefined]);
  assert.ok(counter.n > 1000, 'the work of the minute is counted');
  assert.deepEqual(out.slice(0, 2), two({ e: 1250 }));
  assert.equal(out.length, 3);
  assert.deepEqual(movesOf(out, JOIN), [{ at: 1250, from: [365, 150], to: [230, 150] }]);
  assert.ok(standing(out).every((n) => n === 2));
});

test('the same input gives the same records', () => {
  assert.deepEqual(reshape(JOIN, 3, two()), reshape(JOIN, 3, two()));
});

test('a table for 6 is split for two groups of 4', () => {
  const res = groups([6, '19:30'], [4, '21:00'], [4, '21:00']);
  const first = reshape(res, 2, [at(150, 150, { k: 2, p: 1 })]);
  assert.equal(first.length, 3);
  assert.equal(first[0].e, 1250);
  assert.equal(tableOf(first, 2)[0].s, 1250);
  const rest = first.filter((t) => t.p === null);
  assert.deepEqual(
    rest.map((t) => [t.k, t.s]),
    [[1, 1250]],
  );
  const out = reshape(res, 3, first);
  assert.equal(out[0], first[0], 'records not involved are the same objects');
  assert.equal(tableOf(out, 2)[0], tableOf(first, 2)[0]);
  assert.equal(out.length, 3, 'the free module becomes the table: nothing is left of it');
  const [t] = tableOf(out, 3);
  assert.deepEqual([t.x, t.y, t.s], [rest[0].x, rest[0].y, 1250]);
  const moves = movesOf(out, res);
  assert.equal(moves.length, 1);
  assert.equal(moves[0].at, 1250);
  assert.ok(standing(out).every((n) => n === 2));
});

test('the new table keeps its distance from the module left over', () => {
  // A group of 3 would have its seats even side by side with the module left over.
  const res = groups([6, '19:30'], [3, '21:00']);
  const out = reshape(res, 2, [at(150, 150, { k: 2, p: 1 })]);
  const [t] = tableOf(out, 2);
  const [rest] = out.filter((u) => u.p === null);
  assert.ok(Math.max(Math.abs(t.x - rest.x), Math.abs(t.y - rest.y)) > 80);
  movesOf(out, res);
});

test('a split that would leave the free modules too close to each other is not made', () => {
  // The arms and the middle of a U: what is left of it has chairs facing within 45 cm.
  const res = groups([10, '19:30'], [4, '21:00']).map((g) => ({ ...g, r: '' }));
  const u = [at(1400, 250, { sh: 'U', k: 3, a: 2, p: 1 })];
  movesOf(u, res.slice(0, 1), { stock: null, maxMoves: null });
  const out = reshape(res, 2, u, { limits: { stock: null, maxMoves: null } });
  assert.ok(out);
  movesOf(out, res, { stock: null, maxMoves: null });
});

test('a table promised to a later minute is not taken apart earlier', () => {
  // The second table leaves its place at 22:30 for G4, at the other end of the room.
  const res = groups([4, '19:30'], [4, '19:30'], [6, '22:00'], [4, '22:30']);
  const [a, b] = two();
  assert.equal(reshape(res, 3, [a, { ...b, e: 1350 }, at(700, 300, { p: 4, s: 1350 })]), null);
  assert.ok(reshape(res, 3, [a, b]));
});

test('with no moves allowed the tables stay apart', () => {
  assert.equal(reshape(JOIN, 3, two(), { limits: { stock: 2, maxMoves: 0 } }), null);
  assert.ok(reshape(JOIN, 3, two(), { limits: { stock: 2, maxMoves: 1 } }));
});

test('a table that needs no move takes the group even with no moves allowed', () => {
  const res = groups([6, '19:30'], [6, '21:00']);
  const limits = { stock: 2, maxMoves: 0 };
  const out = reshape(res, 2, [at(150, 150, { k: 2, p: 1 })], { limits });
  assert.deepEqual([out.length, out[0].e, out[1].x, out[1].y, out[1].s], [2, 1250, 150, 150, 1250]);
  assert.deepEqual(movesOf(out, res, limits), []);
});

test('a group still seated keeps its table', () => {
  const res = groups([4, '19:30', 180], [4, '19:30'], [6, '21:00']);
  assert.equal(reshape(res, 3, two()), null);
});

test('tables too far apart are not joined', () => {
  const far = [at(150, 150, { p: 1 }), at(700, 150, { p: 2 })];
  assert.equal(reshape(JOIN, 3, far), null);
});

test('a fixed table and a table with a later group are not used', () => {
  const [a, b] = two();
  assert.equal(reshape(JOIN, 3, [a, { ...b, lock: true }]), null);
  const res = [...JOIN, { id: 4, n: 'G4', p: 4, t: '22:30', d: 60, r: 'S' }];
  assert.equal(reshape(res, 3, [a, { ...b, e: 1250 }, at(365, 150, { p: 4, s: 1250 })]), null);
  // A free table counts.
  assert.ok(reshape(res, 3, [a, { ...b, p: null }]));
});

test('the record of a guest does not make a fixed table movable', () => {
  const [a, b] = two();
  assert.equal(reshape(JOIN, 3, [a, { ...b, p: null, lock: true, e: 1170 }, { ...b, s: 1170 }]), null);
});

test('the new table keeps clear of a table that comes later in the evening', () => {
  const res = [...JOIN, { id: 4, n: 'G4', p: 4, t: '23:30', d: 60, r: 'S' }];
  // Set by hand where the joined table would go.
  const later = at(230, 290, { p: 4, s: 1350, lock: true });
  assert.equal(reshape(res, 3, [...two(), later]), null);
});

test('the latest minute at which it works is taken', () => {
  // Both tables are free from 20:50; a third one, far away, becomes ready at 21:20.
  const res = groups([4, '19:30'], [4, '19:30'], [6, '22:00'], [4, '20:00']);
  const out = reshape(res, 3, [...two(), at(800, 150, { p: 4 })], { limits: { stock: 3, maxMoves: null } });
  assert.equal(tableOf(out, 3)[0].s, 1280);
  movesOf(out, res, { stock: 3, maxMoves: null });
});

test('the tables are ready no earlier than the last group on them has left', () => {
  const res = groups([4, '19:30'], [4, '19:30', 75], [6, '22:00']);
  const out = reshape(res, 3, two());
  assert.equal(tableOf(out, 3)[0].s, 1265);
  movesOf(out, res);
});

test('a seated group in the way of a slide stops it (squeezed closer than a valid plan allows)', () => {
  const res = groups([4, '19:30'], [4, '19:30'], [6, '22:00'], [4, '20:45', 120]);
  const apart = [at(150, 150, { p: 1 }), at(430, 150, { p: 2 })];
  // A long fixed table squeezed against the module that has to slide: only the slide
  // is in question, the new table keeps its distance from it.
  const wall = (p) => at(445, 75, { k: 5, rot: 1, p, lock: true });
  const limits = { stock: null, maxMoves: null };
  assert.ok(reshape(res, 3, [...apart, wall(null)], { limits }), 'nobody at it: the module slides');
  assert.equal(reshape(res, 3, [...apart, wall(4)], { limits }), null);
});

test('no earlier than the first arrival, no later than the arrival of the group', () => {
  const res = groups([6, '21:00'], [4, '21:30'], [4, '19:30']);
  const free = [at(150, 150), at(365, 150)];
  // Nobody is on a table: nothing becomes ready.
  assert.equal(reshape(res, 1, free), null);
  // G2 is ready at 22:50, after G1 has arrived.
  assert.equal(reshape(res, 1, [at(150, 150, { p: 2 }), at(365, 150)]), null);
  const out = reshape(res, 1, [at(150, 150, { p: 3 }), at(365, 150)]);
  assert.equal(tableOf(out, 1)[0].s, 1250);
});

test('the requested room, shape and number of tables are respected', () => {
  assert.equal(reshape([...JOIN.slice(0, 2), { ...JOIN[2], r: 'R' }], 3, two()), null);
  assert.equal(reshape([...JOIN.slice(0, 2), { ...JOIN[2], tv: 2 }], 3, two()), null);
  assert.equal(reshape([...JOIN.slice(0, 2), { ...JOIN[2], p: 40 }], 3, two()), null);
  const merged = [...JOIN.slice(0, 2), { ...JOIN[2], r: 'R' }];
  assert.ok(reshape(merged, 3, two(), { settings: { merge: true } }), 'a room joined to the requested one');
  const res = [...JOIN.slice(0, 2), { ...JOIN[2], sh: 'L', cap: 'no' }];
  const out = reshape(res, 3, [...two(), at(580, 150)], { limits: { stock: null, maxMoves: null } });
  const [t] = tableOf(out, 3);
  assert.deepEqual([t.sh, t.h], ['L', [0, 0]]);
  movesOf(out, res, { stock: null, maxMoves: null });
});

test('modules that are not needed stay where they are', () => {
  const res = groups([8, '19:30'], [4, '21:00']);
  const out = reshape(res, 2, [at(150, 150, { k: 3, p: 1 })]);
  const rest = out.filter((t) => t.p === null);
  assert.equal(rest.length, 2);
  for (const t of rest) assert.ok([150, 230, 310].includes(t.x) && t.y === 150 && t.s === 1250);
  assert.equal(movesOf(out, res, { stock: 3, maxMoves: null }).length, 1);
  assert.deepEqual(standing(out), [3, 3]);
});

// The page puts tables on multiples of 5; the grids of the Rettangolare and the Quadrata end in 2 or 7.
for (const [r, x, y] of [
  ['R', 1700, 200],
  ['Q', 1700, 900],
]) {
  const inRoom = (list) => list.map((g) => ({ ...g, r }));
  const limits = { stock: null, maxMoves: null };

  test(`tables placed by hand on multiples of 5 are joined, room ${r}`, () => {
    const res = inRoom(JOIN);
    const out = reshape(res, 3, [at(x, y, { p: 1 }), at(x + 215, y, { p: 2 })], { limits });
    assert.deepEqual([tableOf(out, 3)[0].x, tableOf(out, 3)[0].y], [x, y]);
    movesOf(out, res, limits);
  });

  test(`a table placed by hand on a multiple of 5 is split, room ${r}`, () => {
    const res = inRoom(groups([6, '19:30'], [4, '21:00']));
    const out = reshape(res, 2, [at(x, y, { k: 2, p: 1 })], { limits });
    assert.equal(movesOf(out, res, limits).length, 1);
  });

  test(`a table placed by hand on a multiple of 5 is used as it is, room ${r}`, () => {
    const res = inRoom(groups([6, '19:30'], [6, '21:00']));
    const out = reshape(res, 2, [at(x, y, { k: 2, p: 1 })], { limits });
    assert.deepEqual([tableOf(out, 2)[0].x, tableOf(out, 2)[0].y], [x, y]);
    assert.deepEqual(movesOf(out, res, limits), []);
  });
}

test('a group larger than one table takes is not reshaped', () => {
  assert.equal(reshape(JOIN, 3, two(), { maxPerTable: 5 }), null);
  assert.ok(reshape(JOIN, 3, two(), { maxPerTable: 6 }));
});

test('the work is counted also when nothing fits', () => {
  const counter = { n: 0 };
  const far = [at(150, 150, { p: 1 }), at(700, 150, { p: 2 })];
  assert.equal(reshape(JOIN, 3, far, { counter }), null);
  // At least the two tables looked at and kept as obstacles.
  assert.ok(counter.n > 200, `counted ${counter.n}`);
});

test('without a limit given, one table takes at most 26', () => {
  const tried = (p, maxPerTable) => {
    const counter = { n: 0 };
    reshape(groups([4, '19:30'], [p, '21:00']), 2, [at(150, 150, { p: 1 })], { counter, maxPerTable });
    return counter.n > 0;
  };
  assert.deepEqual([tried(26), tried(27), tried(27, 40)], [true, false, true]);
});

test('a later slide that the new table would block is not allowed to', () => {
  // G3 would take the two free tables at the bottom. Later a module has to get
  // from one side of a wall of G4 to the other, and could only go under it.
  const res = groups([4, '19:30'], [4, '19:30'], [6, '22:30'], [4, '22:00', 120], [4, '22:40']);
  const side = { rot: 1, h: [0, 0], lock: true };
  const later = [at(400, 150, { ...side, e: 1360 }), at(600, 150, { ...side, p: 5, s: 1360 })];
  const wall = [40, 120].map((y) => at(500, y, { h: [0, 0], p: 4, lock: true }));
  const free = [at(500, 350, { p: 1 }), at(700, 350, { p: 2 })];
  const limits = { stock: null, maxMoves: null };
  const input = [...free, ...wall, ...later];
  const blocked = (tables) =>
    checkEvening(tables, res, makeEnv({}, res), SIM, limits).warnings.filter((w) => w.startsWith('Alle 22:40'));
  assert.deepEqual(blocked(input), [], 'the slide is possible as things are');
  assert.ok(reshape(res, 3, [...free, ...wall], { limits }), 'without the later slide the tables are joined');
  assert.equal(reshape(res, 3, input, { limits }), null);
});

test('a module that had just slid in counts as a move of the group that takes it', () => {
  // The free module at (150, 150) comes from below at 20:50: keeping it would make two moves.
  const res = groups([4, '19:30'], [6, '21:00']);
  const tables = [at(365, 150, { p: 1 }), at(150, 250, { e: 1250 }), at(150, 150, { s: 1250 })];
  const limits = { stock: null, maxMoves: 1 };
  const out = reshape(res, 2, tables, { limits });
  assert.equal(movesOf(out, res, limits).length, 1);
});

test('only a few places are checked in full at each minute', () => {
  // Eight modules that have all just slid in: every place for G2 makes one move too many.
  const res = groups([4, '19:30'], [6, '21:00']);
  const singles = [150, 365, 580, 795].flatMap((x) =>
    [150, 365].flatMap((y) => [at(x, y + 100, { e: 1250 }), at(x, y, { s: 1250 })]),
  );
  const counter = { n: 0 };
  const tables = [at(1800, 300, { p: 1 }), ...singles];
  assert.equal(reshape(res, 2, tables, { limits: { stock: null, maxMoves: 1 }, counter }), null);
  assert.ok(counter.n < 100000, `counted ${counter.n}`);
});

test('large free blocks cost a bounded amount of work', () => {
  // Three free blocks of 7, 7 and 6 modules among 29 tables of groups still to come.
  const env = makeEnv();
  const space = new Space(env, 4);
  const rnd = seeded(36);
  const tables = [];
  const list = [];
  const put = (spec, room, p, time) => {
    const t = space.find(spec, room, Math.floor(rnd() * 4), { n: 0 });
    if (!t) return;
    space.add(t);
    list.push([p, time]);
    tables.push({ ...t, p: list.length });
  };
  [7, 7, 6].forEach((k, i) => {
    const rot = rnd() < 0.3 ? 1 : 0;
    put({ sh: 'I', k, a: 0, h: [1, 1], in: 1, rot, mir: 0 }, [1, 2, 0][i], 2 * k, '19:30');
  });
  for (let i = 0; tables.length < 32 && i < 600; i++) {
    const p = 2 + Math.floor(rnd() * 5);
    put({ ...tableSpecs({ p }, env.p)[0], rot: 0, mir: 0 }, i % 3, p, '20:45');
  }
  list.push([4, '21:00']);
  const res = groups(...list).map((g) => ({ ...g, r: '' }));
  for (const maxMoves of [4, null]) {
    const counter = { n: 0 };
    reshape(res, res.length, tables, { limits: { stock: null, maxMoves }, counter });
    assert.ok(counter.n < 100000, `counted ${counter.n}`);
  }
});

test('one call tries at most 1500 places out of blocks', () => {
  const env = makeEnv();
  const turns = turnsBySize(groupOf(groups([8, '21:00'])[0], SIM), env)[0];
  const blocks = [at(150, 150, { k: 7 }), at(1700, 150, { k: 7 }), at(1700, 900, { k: 6 })];
  const free = blocks.flatMap((b) => modulesOf(b).map(([x, y]) => ({ at: [x, y], table: b })));
  const byKey = new Map(free.map((m, i) => [cornerKey(m.at), i]));
  const budget = { n: SLIDE_PLACES };
  const list = () => slides(turns, free, joined(free, byKey), env, budget, { n: 0 });
  assert.equal(list().length, 1500);
  assert.deepEqual(list(), [], 'the budget is for the call, not for each list');
});

/** Modules of a record, counted from its shape alone. */
const size = (t) => t.k + (t.sh === 'L' ? t.a : t.sh === 'U' ? 2 * t.a : 0);
const modulesAt = (tables, minute) =>
  tables.reduce((n, t) => n + ((t.s ?? -Infinity) <= minute && minute < (t.e ?? Infinity) ? size(t) : 0), 0);

test('random evenings with the doors open: no new warning, no module more or less', () => {
  const rnd = seeded(7);
  const settings = { doors: true };
  let found = 0;
  for (let round = 0; round < 40; round++) {
    const env = makeEnv(settings);
    const space = new Space(env, 4);
    const tables = [];
    const list = [];
    for (let tries = 0; tables.length < 4 + (round % 12) && tries < 60; tries++) {
      const p = 2 + Math.floor(rnd() * 9);
      const spec = { ...tableSpecs({ p }, env.p)[0], rot: 0, mir: 0 };
      const t = space.find(spec, tries % 3, Math.floor(rnd() * 4), { n: 0 });
      if (!t) continue;
      space.add(t);
      list.push([p, rnd() < 0.5 ? '19:30' : '19:45']);
      tables.push({ ...t, p: list.length });
    }
    list.push([2 + Math.floor(rnd() * 9), '21:30']);
    const res = groups(...list).map((g) => ({ ...g, r: '' }));
    const limits = { stock: null, maxMoves: round % 2 ? 2 : 4 };
    const before = checkEvening(tables, res, makeEnv(settings, res), SIM, limits).warnings;
    const out = reshape(res, res.length, tables, { limits, settings });
    if (!out) continue;
    found++;
    const { warnings } = checkEvening(out, res, makeEnv(settings, res), SIM, limits);
    // Aisles and reachability are not checked while reshaping: the planner does.
    const fresh = warnings.filter((w) => !before.includes(w) && !/corsia|Non raggiungibile/.test(w));
    assert.deepEqual(fresh, [], `round ${round}`);
    for (const minute of [1100, 1250, 1265, 1400]) {
      assert.equal(modulesAt(out, minute), modulesAt(tables, minute), `round ${round} at ${minute}`);
    }
  }
  assert.ok(found > 15, `only ${found} found`);
});

/** Calls of the parts charged `cost`: each charge is made large enough to be read off the counter. */
function callsOf(cost, t, run) {
  const was = COST[cost];
  t.after(() => (COST[cost] = was));
  COST[cost] = 1e9;
  const counter = { n: 0 };
  return { out: run(counter), calls: Math.floor(counter.n / 1e9) };
}

test('one call checks at most 200 places against the modules that can slide', (t) => {
  // Free blocks of 7, 6, 5 and 4 modules among 32 tables: nothing serves the group of 8 in the Quadrata.
  const env = makeEnv();
  const space = new Space(env, 4);
  const rnd = seeded(22);
  const tables = [];
  const list = [];
  const put = (spec, room, p, time) => {
    const found = space.find(spec, room, Math.floor(rnd() * 4), { n: 0 });
    if (!found) return;
    space.add(found);
    list.push([p, ...time]);
    tables.push({ ...found, p: list.length });
  };
  [7, 6, 5, 4].forEach((k, i) => {
    const rot = rnd() < 0.3 ? 1 : 0;
    put({ sh: 'I', k, a: 0, h: [1, 1], in: 1, rot, mir: 0 }, [1, 2, 0, 1][i], 2 * k, ['19:30']);
  });
  for (let i = 0; tables.length < 32 && i < 900; i++) {
    const p = 2 + Math.floor(rnd());
    const time = [`19:${30 + 5 * Math.floor(rnd() * 6)}`, 60 + 15 * Math.floor(rnd() * 13)];
    put({ ...tableSpecs({ p }, env.p)[0], rot: 0, mir: 0 }, i % 3, p, time);
  }
  assert.equal(tables.length, 32);
  list.push([8, '22:30']);
  const res = groups(...list).map((g) => ({ ...g, r: g.id === list.length ? 'Q' : '' }));
  const limits = { stock: null, maxMoves: 4 };
  const { out, calls } = callsOf('settle', t, (counter) => reshape(res, res.length, tables, { limits, counter }));
  assert.equal(out, null);
  assert.equal(calls, 200);
});

/** G3 takes the two tables at 20:50 and stays until 22:20; `later` changes them meanwhile. */
function joinedWith(later, t) {
  const limits = { stock: null, maxMoves: null };
  return callsOf('moves', t, (counter) => reshape(JOIN, 3, [...two(), ...later], { limits, counter }));
}

test('a later minute at which no module changes place costs no search for moves', (t) => {
  // A table far away is laid again ten times where it stands.
  const again = Array.from({ length: 11 }, (_, i) =>
    at(1800, 300, { ...(i && { s: 1260 + i * 5 }), ...(i < 10 && { e: 1265 + i * 5 }) }),
  );
  const { out, calls } = joinedWith(again, t);
  assert.ok(out);
  // Only the moves of the minute the tables are joined.
  assert.equal(calls, 1);
});

test('a later slide is compared with the evening as it was only when something is stuck', (t) => {
  const { out, calls } = joinedWith([at(1800, 300, { e: 1300 }), at(1800, 420, { s: 1300 })], t);
  assert.ok(out);
  assert.equal(calls, 2);
});
