import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupOf } from '../../src/engine/chains.js';
import { reshapeFor } from '../../src/engine/reshape.js';
import { Space } from '../../src/engine/space.js';
import { checkEvening } from '../../src/evening/check.js';
import { moments } from '../../src/evening/timeline.js';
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
function reshape(res, id, tables, { limits = NONE, settings = {}, counter = { n: 0 }, maxPerTable = 26 } = {}) {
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
  assert.ok(counter.n > 0);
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
  const res = groups([10, '19:30'], [4, '21:00']);
  const u = [at(150, 200, { sh: 'U', k: 3, a: 2, p: 1 })];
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

test('a join keeps at least one free module where it stands', () => {
  // Set by hand off the 5 cm grid: no table can stay on either of them, and a
  // table that would need every module to slide is given up.
  const off = [at(151, 151, { p: 1 }), at(366, 151, { p: 2 })];
  assert.equal(reshape(JOIN, 3, off), null);
  // With one of them on the grid it stays, and the other slides to it.
  const out = reshape(JOIN, 3, [at(150, 150, { p: 1 }), off[1]]);
  assert.deepEqual([tableOf(out, 3)[0].x, tableOf(out, 3)[0].y], [150, 150]);
});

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
