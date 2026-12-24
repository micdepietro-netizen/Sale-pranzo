// Every problem about a distance is in the list and has its red number on the
// plan: the two are checked together, over the analysis the app makes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze } from '../../src/checks/analyze.js';
import { buildFloor } from '../../src/plan/floor.js';
import { OBSTACLES, ROOMS } from '../../src/plan/rooms.js';
import { tooCloseToWall } from '../../src/tables/geom.js';
import { DEFAULT_SPACING } from '../../src/state/defaults.js';
import { allDistances, problems } from '../../src/ui/plan/labels.js';

/** A table of one module: chairs on all sides reach 45 cm out of it. */
const at = (x, y, o) => ({ x, y, sh: 'I', k: 1, a: 0, rot: 0, mir: 0, h: [1, 1], in: 1, p: null, ...o });

/** What the list and the plan say of the distances, one line for each. */
function said(tables, { spacing, zones = [] } = {}) {
  const p = { ...DEFAULT_SPACING, ...spacing };
  const env = { p, floor: buildFloor(p), zones, resById: () => undefined };
  const A = analyze(tables, env);
  const list = problems({ S: { tables, res: [], p }, A, unplaced: [], autoSplit: [] });
  const written = [];
  for (const { text, tables: about } of list) {
    const pair = /solo (\d+) cm di passaggio/.exec(text);
    if (pair) written.push(`${about.join('+')}: ${pair[1]}`);
    if (text.includes('Sedie a meno di')) written.push(`${about}: wall`);
  }
  const red = allDistances(A.g, p)
    .filter((d) => d.bad)
    .map((d) => `${d.tables.join('+')}: ${d.tables.length > 1 ? Math.round(d.cm) : 'wall ' + Math.round(d.cm)}`);
  return { list: written.sort(), red: red.sort(), texts: list.map((x) => x.text).join('; ') };
}

/** The list and the plan say these, and nothing else. */
function both(tables, pairs, walls = [], o) {
  const { list, red, texts } = said(tables, o);
  assert.deepEqual(list, [...pairs, ...walls.map(([i]) => `${i}: wall`)].sort(), texts);
  assert.deepEqual(red, [...pairs, ...walls.map(([i, cm]) => `${i}: wall ${cm}`)].sort(), texts);
}

/** Two tables of Quadrata, away from the walls, with cm between their chairs. */
const apart = (cm) => [at(1700, 1000), at(1700 + 170 + cm, 1000)];

test('a narrow passage between two tables', () => both(apart(20), ['0+1: 20']));

test('chairs that touch', () => both(apart(0), ['0+1: 0']));

test('a passage under the minimum by less than a centimeter', () => both(apart(44.8), ['0+1: 45']));

test('a passage of exactly the minimum is neither', () => both(apart(45), []));

test('two tables across the opening between Saletta and Rettangolare', () => {
  // The chairs in the opening have no wall of their room behind: that is said too.
  both(
    [at(842, 250), at(1042, 250)],
    ['0+1: 30'],
    [
      [0, 0],
      [1, 0],
    ],
  );
});

test('a passage wider than the reach of the plain distances', () => {
  both(apart(200), ['0+1: 200'], [], { spacing: { seat: 210 } });
});

test('chairs too close to each of the four walls', () => {
  both([at(1457 + 45 + 10, 1000)], [], [[0, 10]]);
  both([at(2343 - 125 - 10, 1000)], [], [[0, 10]]);
  both([at(1900, 1561 - 125 - 10)], [], [[0, 10]]);
  both([at(400, 75 + 45 + 10)], [], [[0, 10]]);
});

test('chairs against the wall', () => both([at(2343 - 125, 1000)], [], [[0, 0]]));

test('chairs too close to a pillar', () => both([at(1100, 575 - 125 - 10)], [], [[0, 10]]));

test('a corner has a number for each wall', () => {
  const { red } = said([at(2343 - 125 - 10, 1561 - 125 - 20)]);
  assert.deepEqual(red, ['0: wall 10', '0: wall 20']);
});

test('a wall the checks let chairs stand against has a plain number', () => {
  // The band of Rettangolare along the pillars.
  both([at(1900, 640 - 125 - 10)], []);
});

test('overlapping tables, a zone and a table outside have no red number', () => {
  for (const [tables, o, message] of [
    [[at(1700, 1000), at(1730, 1000)], {}, /sovrapposti/],
    [[at(1700, 1000)], { zones: [[1700, 1000, 100, 100]] }, /zona/],
    [[at(100, 1000)], {}, /Fuori sala/],
  ]) {
    const { red, texts } = said(tables, o);
    assert.match(texts, message);
    assert.deepEqual(red, []);
  }
});

test('chairs against a bottom corner pillar, which the grid puts half a centimeter in front', () => {
  // Back of the chair at 1510, the face of the pillar at 1509.5.
  both([at(1460, 1510 - 125)], [], [[0, 0]]);
  both([at(2260, 1510 - 125)], [], [[0, 0]]);
});

/** Repeatable numbers from 0 to 1. */
const random = (seed) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

/**
 * The free space behind the chairs analyze() refuses, on its grid: for each,
 * with the test analyze() makes, the smallest clearance still refused, less half
 * a cell and one. Counted down from the clearance in force, as a longer strip
 * can reach the band where chairs may stand against the wall.
 */
function measured([{ r, ch }], { floor, p }) {
  const gaps = ch
    .filter((z) => tooCloseToWall(z, r, p.wallc, floor))
    .map((z) => {
      let c = p.wallc;
      while (c > 1 && tooCloseToWall(z, r, c - 1, floor)) c--;
      return c - 3;
    });
  return Math.max(0, Math.min(...gaps));
}

test('on random plans the red wall numbers are those of the checks', () => {
  const next = random(7);
  const pick = (list) => list[Math.floor(next() * list.length)];
  /** A multiple of 5 near one of the two ends, as the app places tables. */
  const near = (from, to) => 5 * Math.round((next() < 0.5 ? from + next() * 90 : to - next() * 90) / 5);
  const sides = OBSTACLES.map(([x, y, w, h]) => ({ x, y, w, h }));
  let reported = 0;
  const floors = {};
  for (let n = 0; n < 1500; n++) {
    const p = { ...DEFAULT_SPACING, wallc: pick([30, 40, 60]), doors: next() < 0.5, merge: next() < 0.5 };
    const floor = (floors[`${p.doors} ${p.merge}`] ??= buildFloor(p));
    const env = { p, floor, zones: [], resById: () => undefined };
    const R = pick(ROOMS);
    const shape = { k: pick([1, 2, 3]), rot: pick([0, 1]) };
    const [w, h] = shape.rot ? [80, 80 * shape.k] : [80 * shape.k, 80];
    let x = near(R.x + 45, R.x + R.w - w - 45);
    let y = near(R.y + 45, R.y + R.h - h - 45);
    // Half of the time against a pillar or an inner wall.
    if (next() < 0.5) {
      const o = pick(sides);
      x = 5 * Math.round(pick([o.x - w - 45 - next() * 40, o.x + o.w + 45 + next() * 40, o.x - next() * w]) / 5);
      y = 5 * Math.round(pick([o.y - h - 45 - next() * 40, o.y + o.h + 45 + next() * 40, o.y - next() * h]) / 5);
    }
    const tables = [at(x, y, shape)];
    const A = analyze(tables, env, true);
    const red = allDistances(A.g, p)
      .filter((d) => d.bad)
      .map((d) => d.cm);
    const wrong = A.V[0].some((m) => m.startsWith('Sedie a meno'));
    const where = JSON.stringify({ x, y, ...shape, wallc: p.wallc, doors: p.doors, merge: p.merge, red });
    assert.equal(red.length > 0, wrong, where);
    if (!wrong) continue;
    reported++;
    const grid = measured(A.g, env);
    assert.ok(Math.abs(Math.min(...red) - grid) <= 2.5, `${where} checks ${grid}`);
  }
  assert.ok(reported > 200, String(reported));
});

/** The plain numbers of a table, by the point its line ends at. */
const plain = (table, spacing) =>
  allDistances(analyze([table], env(spacing)).g, { ...DEFAULT_SPACING, ...spacing })
    .filter((d) => !d.bad && d.tables.length === 1)
    .map((d) => [d.x1, d.y1, d.x2, d.y2, Math.round(d.cm)]);
const env = (spacing) => {
  const p = { ...DEFAULT_SPACING, ...spacing };
  return { p, floor: buildFloor(p), zones: [], resById: () => undefined };
};
/** The numbers whose line ends at y. */
const endingAt = (list, y) => list.filter((d) => d[1] === y || d[3] === y).map((d) => d[4]);

test('a plain number measures to the closed door that is there, and the table stays not red', () => {
  // The back of the chairs at 655, the face of the door at 652.
  const table = at(1700, 700);
  assert.deepEqual(endingAt(plain(table), 652), [3]);
  assert.deepEqual(endingAt(plain(table), 640), []);
  assert.deepEqual(analyze([table], env()).V, [[]]);
  // Open, the wall of the room again.
  assert.deepEqual(endingAt(plain(table, { doors: true }), 640), [15]);
});

test('the other side of the door, in Rettangolare', () => {
  // The front of the chairs at 588; the door begins at 628, the room ends at 640.
  assert.deepEqual(endingAt(plain(at(1700, 463)), 628), [40]);
});

test('and to a pillar, where the line ends on it', () => {
  // The pillar [2291.5, 1509.5]: the chairs end at 1479.5, over its column.
  const list = plain(at(2230, 1354.5));
  assert.deepEqual(endingAt(list, 1509.5), [30]);
  const [x] = list.find((d) => d[3] === 1509.5 || d[1] === 1509.5);
  assert.ok(x >= 2291.5 && x <= 2343, String(x));
});

test('no number where the table touches the pillar or the door', () => {
  assert.deepEqual(endingAt(plain(at(1700, 697)), 652), []);
});
