import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze } from '../../src/checks/analyze.js';
import { checkEvening } from '../../src/evening/check.js';
import { reservationsFromPlan } from '../../src/reservations/fromplan.js';
import { layoutFromText, layoutToText } from '../../src/state/layouttext.js';
import { cleanTable } from '../../src/state/entries.js';
import { normalizeTable } from '../../src/state/restore.js';
import { suits } from '../../src/engine/unit.js';
import { freeStretches, geometry } from '../../src/tables/geom.js';
import { chairZones, formKey, placeKey, shape, sidesOf } from '../../src/tables/shape.js';
import {
  cleanSeats,
  headsOn,
  mirror,
  mirrorsOf,
  plain,
  reseat,
  setGroup,
  setSeats,
  sideCount,
  sideSeats,
} from '../../src/tables/sides.js';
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
const manual = (sides, fields) => table({ manual: 1, sides, of: fields?.p ?? null, ...fields });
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

const env = makeEnv();
/** Seats, free centimeters and blocked, side by side. */
const room = (g) => g.sides().map((s) => [s.n, s.free, s.blocked]);

test('a side against a wall or outside the rooms is blocked, its number only remembered', () => {
  // The top side is on the wall of the Rettangolare.
  const spot = { x: 1400, y: 75, k: 2, h: [0, 0] };
  const own = manual([3, 3, 0, 0], spot);
  const [g] = geometry([own], env);
  assert.deepEqual(g.sides()[0], { n: 0, normal: 0, free: 0, blocked: true });
  assert.deepEqual(g.sides()[1], { n: 3, normal: 2, free: 160, blocked: false });
  // A head that is off has room all the same.
  assert.deepEqual(g.sides()[2], { n: 0, normal: 0, free: 80, blocked: false });
  assert.equal(g.n, 3);
  assert.equal(g.fp.length, 2 + 3);
  assert.deepEqual(analyze([own], env).V, [[]]);
  assert.equal(geometry([{ ...own, x: -900 }], env)[0].n, 0);
  // Moved away from the wall, the number comes back.
  assert.equal(geometry([{ ...own, y: 300 }], env)[0].n, 6);
});

test('a table of another group against the whole side blocks it until it goes away', () => {
  const own = manual([3, 3, 0, 0], { x: 1600, y: 900, k: 2, p: 1 });
  const other = table({ x: 1600, y: 980, k: 2, p: 2 });
  const [g] = geometry([own, other], env);
  assert.deepEqual(g.sides()[1], { n: 0, normal: 0, free: 0, blocked: true });
  assert.equal(g.n, 3);
  assert.deepEqual(own.sides, [3, 3, 0, 0]);
  assert.equal(geometry([own, { ...other, y: 1200 }], env)[0].n, 6);
});

test('a side covered in part keeps its number on the free stretch, shared among the pieces', () => {
  const own = manual([11, null, null, null], { x: 1500, y: 900, k: 6, h: [0, 0] });
  const above = (x) => table({ x, y: 820 });
  const top = (others) => {
    const [g] = geometry([own, ...others], env);
    return { side: g.sides()[0], zones: g.ch.filter((z) => z[4] === 0) };
  };
  // Two modules covered at the right end: 11 seats on the other 320 cm.
  const part = top([above(1820), above(1900)]);
  assert.deepEqual(part.side, { n: 11, normal: 4, free: 320, blocked: false });
  assert.deepEqual(part.zones[0].slice(0, 3), [1500, 855, 320 / 11]);
  assert.ok(part.zones.every((z) => z[0] + z[2] <= 1820.001));
  // Two free pieces, of 80 and 320 cm: two seats and nine.
  const two = top([above(1580)]);
  assert.deepEqual(two.side, { n: 11, normal: 5, free: 400, blocked: false });
  assert.deepEqual([two.zones.filter((z) => z[0] < 1580).length, two.zones.filter((z) => z[0] >= 1660).length], [2, 9]);
  // Half a module covered takes the whole module, as for a normal chair.
  assert.equal(top([above(1860)]).side.free, 320);
  // One seat goes to the larger piece.
  const one = geometry([{ ...own, sides: [1, null, null, null] }, above(1580)], env)[0];
  assert.deepEqual(
    one.ch.filter((z) => z[4] === 0).map((z) => [z[0], z[2]]),
    [[1660, 320]],
  );
});

test('the free stretches are the modules where a normal chair fits', () => {
  const t = table({ x: 1600, y: 900, k: 3, h: [0, 0] });
  const [side] = sidesOf(t);
  assert.deepEqual(
    freeStretches(t, side, 45, () => true),
    [[0, 240]],
  );
  assert.deepEqual(
    freeStretches(t, side, 45, (z) => z[0] !== 1680),
    [
      [0, 80],
      [160, 240],
    ],
  );
  assert.deepEqual(
    freeStretches(t, side, 45, () => false),
    [],
  );
  assert.deepEqual(room(geometry([t], env)[0])[0], [3, 240, false]);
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
  const none = [undefined, undefined];
  assert.deepEqual(clean({ manual: 1, sides, of: null }), [1, sides]);
  assert.deepEqual(clean({ manual: 1, sides, of: 4, p: 4 }), [1, sides]);
  assert.deepEqual(clean({ sides, of: null, p: null }), [undefined, sides]);
  for (const manual of [0, true, '1', null]) assert.deepEqual(clean({ manual, sides, of: null }), [undefined, sides]);
  for (const bad of [[1, 2], [100, 0, 0, 0], [-1, 0, 0, 0], [1.5, 0, 0, 0], ['1', 0, 0, 0], 'x', undefined]) {
    assert.deepEqual(clean({ manual: 1, sides: bad, of: null }), none, String(bad));
  }
  // Chosen for another group than the record has, or for nobody knows whom.
  for (const fields of [{ of: 1, p: 2 }, { of: 1 }, { of: null, p: 2 }, {}, { p: 2 }]) {
    assert.deepEqual(clean({ manual: 1, sides, ...fields }), none, JSON.stringify(fields));
  }
  // A form that is not whole, from a text or a saved evening.
  for (const fields of [{ rot: -1 }, { rot: 1.5 }, { rot: '1' }, { k: 2.5 }, { k: '2' }, { a: 1.5 }]) {
    assert.deepEqual(clean({ manual: 1, sides, of: null, ...fields }), none, JSON.stringify(fields));
  }
  assert.deepEqual(cleanSeats({ k: 1, h: [1, 1], of: 3 }), { k: 1, h: [1, 1] });
  // Fields added by an older save, in any order.
  const old = normalizeTable({ x: 0, y: 0, v: 1, manual: 1, sides: [1, 1, 1, 1], of: null });
  assert.equal(old.manual, 1);
  const long = { x: 0, y: 0, sh: 'U', k: 4, manual: 1, sides: [1, 1], of: null };
  assert.equal(normalizeTable(long).sides, undefined);
});

test('the seats are written with their group, and follow it or go', () => {
  const t = table({ p: 3, pp: 2 });
  setSeats(t, [1, 2, 3, 4]);
  assert.deepEqual([t.manual, t.sides, t.of], [1, [1, 2, 3, 4], 3]);
  setSeats(t, t.sides, false);
  assert.deepEqual([t.manual, t.sides, t.of], [undefined, [1, 2, 3, 4], 3]);
  setSeats(t, t.sides);
  setGroup(t, 3);
  assert.deepEqual([t.manual, t.of, t.pp], [1, 3, undefined]);
  const seats = (p) => {
    const own = structuredClone(t);
    setGroup(own, p);
    return [own.p, own.manual, own.sides, own.of];
  };
  assert.deepEqual(seats(5), [5, undefined, undefined, undefined]);
  assert.deepEqual(seats(null), [null, undefined, undefined, undefined]);
  // Chosen on a free table they wait for the first group put there.
  const free = table({ p: undefined });
  setGroup(free, null);
  setSeats(free, [1, 2, 3, 4]);
  setGroup(free, null);
  assert.deepEqual([free.manual, free.of], [1, null]);
  setGroup(free, 7);
  assert.deepEqual([free.p, free.manual, free.of], [7, 1, 7]);
  setGroup(free, 8);
  assert.equal(free.sides, undefined);
  setGroup(free, null);
  assert.deepEqual([free.p, free.sides], [null, undefined]);
});

test('a list made from the plan keeps the seats of a free table', () => {
  const t = manual([4, 4, 1, 1], { k: 2, p: null });
  reservationsFromPlan([t], [{ n: 10, r: 2, id: 'Q1' }], [], () => 9);
  assert.deepEqual([t.p, t.manual, t.of], [9, 1, 9]);
});

test('a copy that older apps made for another group has the normal seats', () => {
  // 4.0.0 copies the whole record and changes the group alone.
  const mine = manual([11, 11, 0, 0], { x: 1540, y: 900, k: 9, p: 1 });
  const copy = cleanTable({ ...mine, p: 2 });
  assert.equal(geometry([copy], makeEnv())[0].n, 20);
  assert.equal(copy.manual, undefined);
});

test('the sides are told of the table as it was measured, also from a copy', () => {
  const t = manual([5, 4, 1, 2, 2, 1], { x: 1600, y: 900, sh: 'L', k: 3, a: 2 });
  const [g] = geometry([t], makeEnv());
  assert.equal(typeof g.sides, 'function');
  const seats = () => ({ ...g }).sides().map((s) => s.n);
  const was = seats();
  assert.deepEqual(was, [5, 4, 1, 2, 2, 1]);
  t.x += 50;
  assert.deepEqual(seats(), was);
});

test('the plan as text carries the chosen seats, only of a manual table', () => {
  const tables = [manual([11, null, 0, 0], { k: 9 }), table({ x: 5, y: 10, sides: [1, 1, 1, 1] })];
  const text = layoutToText(tables);
  assert.equal(text, '[[0,0,9,0,1,1,"I",0,0,1,[11,null,0,0]],[5,10,1,0,1,1,"I",0,0,1]]');
  assert.equal(layoutFromText(text)[0].of, null);
  // A turn that is none of the four: no chosen seats, and the sides still add up.
  const [odd] = layoutFromText('[[1600,850,3,-1,1,1,"I",0,0,1,[2,2,1,1]]]');
  assert.equal(odd.sides, undefined);
  const [measured] = geometry([odd], makeEnv());
  assert.equal(
    measured.sides().reduce((n, s) => n + s.n, 0),
    measured.n,
  );
  const back = layoutFromText(text);
  assert.deepEqual([back[0].manual, back[0].sides], [1, [11, null, 0, 0]]);
  assert.deepEqual([back[1].manual, back[1].sides], [undefined, undefined]);
  for (const bad of ['[1,2]', 'null', '"x"', '[1,2,3,500]']) {
    const [t] = layoutFromText(`[[0,0,1,0,1,1,"I",0,0,1,${bad}]]`);
    assert.deepEqual([t.manual, t.sides], [undefined, undefined], bad);
  }
});
