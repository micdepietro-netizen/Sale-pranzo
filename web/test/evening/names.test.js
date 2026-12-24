import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eveningNames } from '../../src/evening/names.js';
import { moments } from '../../src/evening/timeline.js';
import { geometry } from '../../src/tables/geom.js';
import { modulesOf } from '../../src/tables/shape.js';
import { makeEnv, table } from '../helpers.js';
import { madeEvenings } from './made.kit.js';

const env = makeEnv();
// Three tables of one module in the Rettangolare, then what happens to them.
const at = (x, fields = {}) => table({ x, y: 200, ...fields });

test('without times the names are those of today', () => {
  const list = [at(1400), at(1100), table({ x: 200, y: 200 }), table({ x: 1600, y: 800 }), table({ x: 0, y: 3000 })];
  assert.deepEqual(
    eveningNames(list, env),
    geometry(list, env).map((g) => g.id),
  );
  assert.deepEqual(eveningNames(list, env), ['R2', 'R1', 'S1', 'Q1', '?']);
});

test('a record on the same place keeps the name, also after a gap', () => {
  const list = [at(1100, { e: 1260 }), at(1400), at(1100, { s: 1260, e: 1300 }), at(1100, { s: 1320, p: 2 })];
  assert.deepEqual(eveningNames(list, env), ['R1', 'R2', 'R1', 'R1']);
});

test('a joined table takes the name of the part that stays', () => {
  // R1 is carried next to R2.
  const list = [at(1400, { e: 1260 }), at(1600, { e: 1260 }), at(1800), at(1520, { k: 2, s: 1260 })];
  assert.deepEqual(eveningNames(list, env), ['R1', 'R2', 'R3', 'R2']);
});

test('when both parts stay, the first in order names the joined table', () => {
  const list = [at(1400, { e: 1260 }), at(1480, { y: 280, e: 1260 }), at(1400, { sh: 'L', k: 2, a: 1, s: 1260 })];
  assert.equal(eveningNames(list, env)[2], 'R1');
});

test('in a split the part that stays keeps the name, the other takes a free one', () => {
  const list = [at(1100, { k: 2, e: 1260 }), at(1500), at(1100, { s: 1260 }), at(1315, { s: 1260 })];
  assert.deepEqual(eveningNames(list, env), ['R1', 'R2', 'R1', 'R3']);
});

test('a part that comes off takes back the name its place had', () => {
  const list = [
    at(1100, { e: 1260 }),
    at(1315, { e: 1260 }),
    at(1100, { k: 2, s: 1260, e: 1320 }),
    at(1100, { s: 1320 }),
    at(1315, { s: 1320 }),
  ];
  assert.deepEqual(eveningNames(list, env), ['R1', 'R2', 'R1', 'R1', 'R2']);
});

test('a table that slides keeps the name, one that changes room cannot', () => {
  const slid = [at(1100), at(1400, { e: 1260 }), at(1420, { s: 1260 })];
  assert.deepEqual(eveningNames(slid, env), ['R1', 'R2', 'R2']);
  const away = [table({ x: 1680, y: 520, e: 1260 }), table({ x: 1680, y: 660, s: 1260 })];
  assert.deepEqual(eveningNames(away, env), ['R1', 'Q1']);
});

test('tables set up with nothing before them take the free names of their room', () => {
  const list = [at(1100), at(2000, { s: 1260 }), at(1400, { s: 1260 }), table({ x: 0, y: 3000, s: 1260 })];
  assert.deepEqual(eveningNames(list, env), ['R1', 'R3', 'R2', '?']);
});

test('the input is not changed', () => {
  const list = [at(1400, { e: 1260 }), at(1520, { k: 2, s: 1260 })];
  const copy = structuredClone(list);
  eveningNames(list, env);
  assert.deepEqual(list, copy);
});

const corners = (t) =>
  String(
    modulesOf(t)
      .map(([x, y]) => `${x} ${y}`)
      .sort(),
  );

for (const [name, evening] of madeEvenings()) {
  test(`${name}: names never collide and only a table that moves changes name`, () => {
    const names = eveningNames(evening.tables, evening.env);
    for (const span of moments(evening.tables)) {
      const standing = span.idx.map((i) => names[i]);
      assert.equal(new Set(standing).size, standing.length, `${standing} from ${span.from}`);
    }
    evening.tables.forEach((t, i) => {
      evening.tables.forEach((u, j) => {
        if (t.e === u.s && u.s !== undefined && corners(t) === corners(u)) assert.equal(names[j], names[i]);
      });
    });
  });
}
