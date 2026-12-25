import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze } from '../../src/checks/analyze.js';
import { checkEvening } from '../../src/evening/check.js';
import { reservationsFromPlan } from '../../src/reservations/fromplan.js';
import { layoutFromText, layoutToText } from '../../src/state/layouttext.js';
import { normalizeTable } from '../../src/state/restore.js';
import { suits } from '../../src/engine/unit.js';
import { geometry } from '../../src/tables/geom.js';
import { chairZones, formKey, placeKey, shape, sidesOf } from '../../src/tables/shape.js';
import { cleanSeats, headsOn, mirror, mirrorsOf, plain, reseat, sideCount, sideSeats } from '../../src/tables/sides.js';
import { makeEnv, table } from '../helpers.js';

const SHAPES = [
  ['I', 1, 0],
  ['I', 2, 0],
  ['I', 9, 0],
  ['L', 1, 2],
  ['L', 3, 1],
  ['L', 4, 3],
  ['U', 2, 2],
  ['U', 3, 2],
  ['U', 5, 1],
];
/** Every shape in every position. */
const all = SHAPES.flatMap(([sh, k, a]) =>
  [0, 1, 2, 3].flatMap((rot) => [0, 1].map((mir) => table({ sh, k, a, rot, mir }))),
);
const ends = (t) => sidesOf(t).map(({ from, to, d }) => [...from, ...to, d]);
const lengths = (t) => sidesOf(t).map((s) => s.length);
const manual = (sides, fields) => table({ manual: 1, sides, ...fields });
const where = (t) => `${t.sh} ${t.k} ${t.a} rot ${t.rot} mir ${t.mir}`;

test('a straight table: long side on top, the one below, the left head, the right one', () => {
  const t = table({ k: 3 });
  assert.deepEqual(ends(t), [
    [0, 0, 240, 0, 0],
    [0, 80, 240, 80, 2],
    [0, 0, 0, 80, 3],
    [240, 0, 240, 80, 1],
  ]);
  assert.deepEqual(
    sidesOf(t).map((s) => s.head),
    [-1, -1, 0, 1],
  );
  assert.deepEqual(lengths(t), [240, 240, 80, 80]);
  // Turned by a quarter the first side is on the right.
  assert.deepEqual(ends({ ...t, rot: 1 })[0], [80, 0, 80, 240, 1]);
});

test('L and U: clockwise from the long outer side, six and eight sides', () => {
  const l = table({ sh: 'L', k: 3, a: 2 });
  assert.deepEqual(
    sidesOf(l).map((s) => [s.d, s.length, s.head]),
    [
      [0, 240, -1],
      [1, 240, -1],
      [2, 80, 1],
      [3, 160, -1],
      [2, 160, -1],
      [3, 80, 0],
    ],
  );
  const u = table({ sh: 'U', k: 4, a: 2 });
  assert.deepEqual(
    sidesOf(u).map((s) => [s.d, s.length]),
    [
      [0, 320],
      [1, 240],
      [2, 80],
      [3, 160],
      [2, 160],
      [1, 160],
      [2, 80],
      [3, 240],
    ],
  );
  // A U two modules wide is a block, an L of one module a line.
  assert.deepEqual(lengths(table({ sh: 'U', k: 2, a: 2 })), [160, 240, 160, 240]);
  assert.deepEqual(lengths(table({ sh: 'L', k: 1, a: 2 })), [80, 240, 80, 240]);
});

test('in every position the sides cover the free edges and keep their length and head', () => {
  for (const t of all) {
    const sides = sidesOf(t);
    const as = `${where(t)}`;
    assert.equal(sides.length, sideCount(t), as);
    assert.equal(
      sides.reduce((n, s) => n + s.length, 0),
      80 * shape(t).edges.length,
      as,
    );
    const straight = sidesOf({ ...t, rot: 0, mir: 0 });
    assert.deepEqual(
      sides.map((s) => s.length),
      straight.map((s) => s.length),
      as,
    );
    assert.equal(sides.filter((s) => s.head >= 0).length, shape(t).edges.filter((e) => e.head >= 0).length, as);
  }
});

test('the two mirrors flip the table on screen, each with its own switch', () => {
  const cells = (t) =>
    shape(t)
      .c.map((q) => q.join())
      .sort();
  for (const t of all) {
    const { w, h } = shape(t);
    for (const axis of ['vertical', 'horizontal']) {
      const flipped = { ...t };
      mirror(flipped, axis);
      const want = shape(t).c.map(([i, j]) => (axis === 'vertical' ? [i, h - 1 - j] : [w - 1 - i, j]));
      assert.deepEqual(cells(flipped), want.map((q) => q.join()).sort(), `${where(t)} ${axis}`);
      // A side stays itself: seen flipped, at the same place in the list.
      const [x, y] = axis === 'vertical' ? [0, 80 * h] : [80 * w, 0];
      const back = sidesOf(flipped).map(({ from, to }) =>
        [from, to].map(([i, j]) => [x ? x - i : i, y ? y - j : j].join()).sort(),
      );
      assert.deepEqual(
        back,
        sidesOf(t).map(({ from, to }) => [from, to].map((q) => q.join()).sort()),
        `${where(t)} ${axis} sides`,
      );
      const before = mirrorsOf(t);
      assert.deepEqual(mirrorsOf(flipped), { ...before, [axis]: !before[axis] });
      mirror(flipped, axis);
      assert.deepEqual([flipped.rot, flipped.mir], [t.rot, t.mir]);
    }
  }
  assert.deepEqual(mirrorsOf({ sh: 'L' }), { vertical: false, horizontal: false });
});

test('a chosen side has exactly its seats, evenly along it, whatever heads and inner side say', () => {
  const t = manual([11, null, 0, 2], { k: 9, h: [0, 0] });
  const zones = chairZones(t, 45);
  assert.deepEqual(sideSeats(t, zones), [11, 9, 0, 2]);
  const top = zones.filter((z) => z[4] === 0);
  assert.deepEqual(top[0], [0, -45, 720 / 11, 45, 0, 1]);
  assert.equal(top[10][0], (720 / 11) * 10);
  assert.deepEqual(
    zones.filter((z) => z[4] === 1),
    [
      [720, 0, 45, 40, 1, 1],
      [720, 40, 45, 40, 1, 1],
    ],
  );
  // Without "Manuale" the numbers are only remembered.
  const off = { ...t, manual: undefined };
  assert.deepEqual(sideSeats(off, chairZones(off, 45)), [9, 9, 0, 0]);
  const inner = manual([null, null, null, 3, null, null], { sh: 'L', k: 3, a: 2, in: 0 });
  assert.deepEqual(sideSeats(inner, chairZones(inner, 45)), [3, 3, 1, 3, 0, 1]);
});

test('a side nobody chose keeps the seats of the normal table, and chosen ones may meet in the corner', () => {
  const l = table({ sh: 'L', k: 3, a: 2 });
  const normal = sideSeats(l, chairZones(l, 45));
  for (let side = 0; side < 6; side++) {
    const sides = Array(6).fill(null);
    sides[side] = 9;
    const t = { ...l, manual: 1, sides };
    assert.deepEqual(sideSeats(t, chairZones(t, 45)), Object.assign([...normal], { [side]: 9 }));
  }
  const both = manual([null, null, null, 2, 2, null], { sh: 'L', k: 3, a: 2 });
  assert.deepEqual(sideSeats(both, chairZones(both, 45)).slice(3, 5), [2, 2]);
  for (const t of all) {
    const sides = Array(sideCount(t))
      .fill(null)
      .map((_, i) => i % 3);
    const own = { ...t, manual: 1, sides, x: 1600, y: 800 };
    assert.deepEqual(sideSeats(own, chairZones(own, 42.5)), sides, where(t));
  }
});

test('chosen seats count against a wall, a table or outside the rooms', () => {
  const env = makeEnv();
  // Its top side is on the wall of the Rettangolare, another table is right below.
  const spot = { x: 1400, y: 75, k: 2, h: [0, 0] };
  const below = table({ x: 1400, y: 155, k: 2 });
  const [normal] = geometry([table(spot), below], env);
  assert.equal(normal.n, 0);
  const own = manual([3, 3, 0, 0], spot);
  const [g] = geometry([own, below], env);
  assert.equal(g.n, 6);
  assert.equal(g.fp.length, 2 + 6);
  assert.equal(geometry([{ ...own, x: -900 }], env)[0].n, 6);
  const { V } = analyze([own, below], env);
  assert.ok(V[0].some((m) => m.startsWith('Sedie a meno di')));
  // A side with no seats against the wall says nothing.
  const clear = analyze([manual([0, 3, 0, 0], spot)], env);
  assert.deepEqual(clear.V, [[]]);
});

test('22 people on 22 chosen seats miss none, and the warnings follow a change of seats', () => {
  const reservations = [{ id: 1, n: 'Rossi', t: '20:30', p: 22, d: 120 }];
  const env = makeEnv({}, reservations);
  const own = manual([11, 11, 0, 0], { x: 1540, y: 900, k: 9, p: 1 });
  const layouts = new Map();
  const check = (t) =>
    checkEvening([t], reservations, env, { open: '19:30', reset: 20 }, { stock: null, maxMoves: null }, layouts)
      .warnings;
  assert.deepEqual(check(own), []);
  assert.match(check(plain(own))[0], /servono 22 posti, ce ne sono 20/);
  assert.notEqual(formKey(own), formKey(plain(own)));
  assert.equal(placeKey(own), placeKey(plain(own)));
});

test('the heads of a manual table are those with seats', () => {
  assert.deepEqual(headsOn(table({ h: [1, 0] })), [1, 0]);
  const t = manual([null, null, 0, 1], { k: 2, h: [1, 0] });
  assert.deepEqual(headsOn(t), [0, 1]);
  assert.deepEqual(headsOn({ ...t, sides: [3, 3, null, null] }), [1, 0]);
  const chain = { sh: 'A', room: -1 };
  assert.ok(suits(manual([null, null, 1, 1], { h: [0, 0] }), chain, {}, 'si'));
  assert.ok(!suits(manual([null, null, 0, 0]), chain, {}, 'si'));
  const list = reservationsFromPlan(
    [manual([4, 4, 1, 2], { h: [0, 0], k: 2 })],
    [{ n: 11, r: 2, id: 'Q1' }],
    [],
    () => 1,
  );
  assert.deepEqual([list[0].p, list[0].cap], [11, 'si']);
});

test('a change of shape or of the number of sides forgets the chosen seats', () => {
  const l = () => manual([1, 2, 3, 4, 5, 6], { sh: 'L', k: 3, a: 2 });
  const after = (fields) => {
    const t = { ...l(), ...fields };
    reseat(t, l());
    return [t.manual, t.sides?.length];
  };
  assert.deepEqual(after({ k: 5, a: 4, rot: 3, mir: 1 }), [1, 6]);
  assert.deepEqual(after({ k: 1 }), [undefined, undefined]);
  assert.deepEqual(after({ sh: 'U' }), [undefined, undefined]);
  const bare = manual([1, 2, 3, 4], { sh: undefined });
  reseat(bare, table({}));
  assert.equal(bare.manual, 1);
});

test('what cannot be right is dropped, remembered numbers stay', () => {
  const clean = (fields) => {
    const t = cleanSeats({ sh: 'I', k: 2, a: 0, ...fields });
    return [t.manual, t.sides];
  };
  const sides = [0, 99, null, 3];
  assert.deepEqual(clean({ manual: 1, sides }), [1, sides]);
  assert.deepEqual(clean({ sides }), [undefined, sides]);
  for (const manual of [0, true, '1', null]) assert.deepEqual(clean({ manual, sides }), [undefined, sides]);
  for (const bad of [[1, 2], [100, 0, 0, 0], [-1, 0, 0, 0], [1.5, 0, 0, 0], ['1', 0, 0, 0], 'x', undefined]) {
    assert.deepEqual(clean({ manual: 1, sides: bad }), [undefined, undefined], String(bad));
  }
  assert.deepEqual(cleanSeats({ k: 1, h: [1, 1] }), { k: 1, h: [1, 1] });
  // Fields added by an older save, in any order.
  const old = normalizeTable({ x: 0, y: 0, v: 1, manual: 1, sides: [1, 1, 1, 1] });
  assert.equal(old.manual, 1);
  assert.equal(normalizeTable({ x: 0, y: 0, sh: 'U', k: 4, manual: 1, sides: [1, 1] }).sides, undefined);
});

test('the plan as text carries the chosen seats, only of a manual table', () => {
  const tables = [manual([11, null, 0, 0], { k: 9 }), table({ x: 5, y: 10, sides: [1, 1, 1, 1] })];
  const text = layoutToText(tables);
  assert.equal(text, '[[0,0,9,0,1,1,"I",0,0,1,[11,null,0,0]],[5,10,1,0,1,1,"I",0,0,1]]');
  const back = layoutFromText(text);
  assert.deepEqual([back[0].manual, back[0].sides], [1, [11, null, 0, 0]]);
  assert.deepEqual([back[1].manual, back[1].sides], [undefined, undefined]);
  for (const bad of ['[1,2]', 'null', '"x"', '[1,2,3,500]']) {
    const [t] = layoutFromText(`[[0,0,1,0,1,1,"I",0,0,1,${bad}]]`);
    assert.deepEqual([t.manual, t.sides], [undefined, undefined], bad);
  }
});
