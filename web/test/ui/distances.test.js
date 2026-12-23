// Every problem about a distance is in the list and has its red number on the
// plan: the two are checked together, over the analysis the app makes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze } from '../../src/checks/analyze.js';
import { buildFloor } from '../../src/plan/floor.js';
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
