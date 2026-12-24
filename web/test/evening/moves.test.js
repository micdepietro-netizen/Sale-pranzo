import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_SLIDE, movesBetween } from '../../src/evening/moves.js';
import { makeEnv, table } from '../helpers.js';

test('a table that stays is not a move', () => {
  const t = table({ x: 1600, y: 800 });
  assert.deepEqual(movesBetween([t], [t], [], makeEnv()), { moves: [], blocked: 0 });
});

test('one metre is a move, three are too many', () => {
  const at = (x) => [table({ x, y: 800 })];
  assert.deepEqual(movesBetween(at(1600), at(1700), [], makeEnv()), {
    moves: [{ from: [1600, 800], to: [1700, 800] }],
    blocked: 0,
  });
  assert.equal(movesBetween(at(1600), at(1900), [], makeEnv()).blocked, 1);
});

test('a slide of exactly two metres is allowed', () => {
  const at = (x) => [table({ x, y: 800 })];
  assert.equal(MAX_SLIDE, 200);
  assert.equal(movesBetween(at(1600), at(1800), [], makeEnv()).blocked, 0);
  assert.equal(movesBetween(at(1600), at(1805), [], makeEnv()).blocked, 1);
});

test('a closed door blocks, an open one does not', () => {
  const a = [table({ x: 1680, y: 520 })];
  const b = [table({ x: 1680, y: 690 })];
  assert.equal(movesBetween(a, b, [], makeEnv({ doors: false })).blocked, 1);
  assert.equal(movesBetween(a, b, [], makeEnv({ doors: true })).blocked, 0);
});

test('a table goes around a pillar', () => {
  const a = [table({ x: 1800, y: 540 })];
  const b = [table({ x: 1920, y: 540 })];
  assert.equal(movesBetween(a, b, [], makeEnv()).blocked, 0);
});

test('a seated group in the doorway blocks', () => {
  const a = [table({ x: 1680, y: 520 })];
  const b = [table({ x: 1680, y: 690 })];
  assert.equal(movesBetween(a, b, [[1607, 620, 237, 20]], makeEnv({ doors: true })).blocked, 1);
  // A chair zone carries its side as a fifth value.
  assert.equal(movesBetween(a, b, [[1607, 620, 237, 20, 2]], makeEnv({ doors: true })).blocked, 1);
});

test('zones to keep free do not stop a slide', () => {
  const at = (x) => [table({ x, y: 800 })];
  const env = makeEnv({ zones: [[1680, 700, 20, 300]] });
  assert.equal(movesBetween(at(1600), at(1700), [], env).blocked, 0);
});

test('joining two tables moves only what has to move', () => {
  const a = [table({ x: 1600, y: 800 }), table({ x: 1760, y: 800 })];
  const { moves, blocked } = movesBetween(a, [table({ x: 1600, y: 800, k: 2 })], [], makeEnv());
  assert.deepEqual([moves, blocked], [[{ from: [1760, 800], to: [1680, 800] }], 0]);
});

test('a pairing is found when the nearest choice would leave one out', () => {
  // 1700 is nearest to 1640, but only 1700 can serve 1880.
  const a = [table({ x: 1540, y: 800 }), table({ x: 1700, y: 800 })];
  const b = [table({ x: 1640, y: 800 }), table({ x: 1880, y: 800 })];
  assert.equal(movesBetween(a, b, [], makeEnv()).blocked, 0);
});

test('moves come in order of destination, however the tables are listed', () => {
  const a = [table({ x: 1900, y: 800 }), table({ x: 1600, y: 1100 }), table({ x: 1600, y: 800 })];
  const b = [table({ x: 1900, y: 900 }), table({ x: 1600, y: 1000 }), table({ x: 1600, y: 900 })];
  const out = movesBetween(a, b, [], makeEnv());
  assert.deepEqual(
    out.moves.map((m) => m.to),
    [
      [1600, 900],
      [1600, 1000],
      [1900, 900],
    ],
  );
  assert.deepEqual(movesBetween(a.toReversed(), b.toReversed(), [], makeEnv()), out);
});

test('a module that appears from nowhere or vanishes is blocked', () => {
  const one = [table({ x: 1600, y: 800 })];
  assert.equal(movesBetween([], one, [], makeEnv()).blocked, 1);
  assert.equal(movesBetween(one, [], [], makeEnv()).blocked, 1);
});

test('every table without a partner is counted', () => {
  const a = [table({ x: 1600, y: 800 }), table({ x: 1600, y: 900 }), table({ x: 1600, y: 1000 })];
  const { moves, blocked } = movesBetween(a, [table({ x: 1700, y: 900 })], [], makeEnv());
  assert.deepEqual([moves.length, blocked], [1, 2]);
});

test('a table cannot leave a place already covered by a seated group', () => {
  const at = (x) => [table({ x, y: 800 })];
  assert.equal(movesBetween(at(1600), at(1700), [[1640, 820, 20, 20]], makeEnv()).blocked, 1);
});

test('a detour that leaves the two metre square is blocked', () => {
  const at = (x, y) => [table({ x, y })];
  const seated = [[1690, 580, 10, 520]];
  assert.equal(movesBetween(at(1600, 800), at(1700, 800), seated, makeEnv()).blocked, 1);
  // The way round exists: it can be walked in shorter slides.
  const way = [at(1600, 800), at(1600, 1000), at(1600, 1150), at(1750, 1150), at(1700, 1000), at(1700, 800)];
  for (let i = 1; i < way.length; i++) assert.equal(movesBetween(way[i - 1], way[i], seated, makeEnv()).blocked, 0);
});

test('tables placed by the program and by hand, on different alignments, can be slid between', () => {
  // Room Q starts at x 1457: the program places at x ending in 2 or 7.
  const { moves, blocked } = movesBetween([table({ x: 1600, y: 800 })], [table({ x: 1702, y: 800 })], [], makeEnv());
  assert.deepEqual([moves, blocked], [[{ from: [1600, 800], to: [1702, 800] }], 0]);
});

test('the two metres are exact between different alignments', () => {
  const at = (x) => [table({ x, y: 800 })];
  assert.equal(movesBetween(at(1600), at(1802), [], makeEnv()).blocked, 1);
  assert.equal(movesBetween(at(1602), at(1800), [], makeEnv()).blocked, 0);
});

test('merged rooms: a slide through the opening between differently aligned tables', () => {
  const env = makeEnv({ merge: true });
  const at = (x, y) => [table({ x, y })];
  assert.deepEqual(movesBetween(at(880, 250), at(1002, 250), [], env), {
    moves: [{ from: [880, 250], to: [1002, 250] }],
    blocked: 0,
  });
  // The opening is the only way through: a group seated in it closes the slide.
  assert.equal(movesBetween(at(880, 250), at(1002, 250), [[967, 157, 30, 275]], env).blocked, 1);
});
