import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { analyze, countWarnings } from '../../src/checks/analyze.js';
import { checkEvening } from '../../src/evening/check.js';
import { moments } from '../../src/evening/timeline.js';
import { layoutFromText } from '../../src/state/layouttext.js';
import { makeEnv, table } from '../helpers.js';

const SIM = { open: '19:30', reset: 20 };
// G1 is at the table from 19:30 (1170) and ready again at 20:50 (1250); G2 arrives at 21:00 (1260).
const RES = [
  { id: 1, n: 'G1', t: '19:30', d: 60, p: 4 },
  { id: 2, n: 'G2', t: '21:00', d: 60, p: 4 },
];
const NONE = { stock: null, maxMoves: null };
const LATE = 'Alle 20:50: un tavolo non può arrivare al suo posto';

const at = (x, y, fields) => table({ x, y, ...fields });
const check = (tables, limits = NONE, reservations = RES) =>
  checkEvening(tables, reservations, makeEnv({}, reservations), SIM, limits);
// Two free tables that become the table of G2 at 20:50.
const joined = () => [at(1600, 860, { e: 1250 }), at(1760, 1140, { e: 1250 }), at(1600, 1000, { k: 2, p: 2, s: 1250 })];

test('the same place reused by a second group needs nothing', () => {
  const tables = [at(1600, 800, { p: 1, e: 1250 }), at(1600, 800, { p: 2, s: 1250 })];
  assert.deepEqual(check(tables), { warnings: [], moves: [], moments: moments(tables) });
});

test('two records on the same place at the same time overlap', () => {
  const { warnings } = check([at(1600, 800, { p: 1, e: 1250 }), at(1600, 800, { p: 2, s: 1240 })]);
  assert.ok(warnings.includes('Q1: Sovrapposto a Q2'));
});

test('a text that holds at several moments is given once', () => {
  const tables = [at(1600, 800), at(1600, 800), at(2000, 800, { e: 1250 })];
  const { warnings } = check(tables);
  assert.deepEqual(warnings.filter((w) => w === 'Q1: Sovrapposto a Q2').length, 1);
});

test('a table taken apart too early or set up too late is not ready', () => {
  assert.deepEqual(check([at(1600, 800, { p: 1, e: 1240 })]).warnings, [
    'G1: il suo tavolo non è pronto alle 19:30',
    'Alle 20:40: un tavolo non può arrivare al suo posto',
  ]);
  assert.deepEqual(check([at(1600, 800, { p: 2 }), at(2000, 800, { p: 1, s: 1171 })]).warnings, [
    'G1: il suo tavolo non è pronto alle 19:30',
    'Alle 19:31: un tavolo non può arrivare al suo posto',
  ]);
});

test('a group without a readable time gets no time warning and never counts as seated', () => {
  const res = [{ ...RES[0], t: '' }, RES[1]];
  const tables = [at(1600, 800, { p: 1, e: 1240 }), at(1600, 800, { p: 1, s: 1240 })];
  assert.deepEqual(check(tables, NONE, res).warnings, []);
});

test('more modules than the restaurant owns give one line, with the highest count', () => {
  const growing = [at(1600, 800), at(1900, 800), at(1600, 1100, { s: 1250 })];
  const { warnings } = check(growing, { stock: 1, maxMoves: null });
  assert.deepEqual(
    warnings.filter((w) => w.startsWith('Servono')),
    ['Servono 3 tavoli da 80 × 80, ne avete 1'],
  );
});

test('more modules standing than the restaurant owns', () => {
  const tables = [at(1600, 800), at(1900, 800)];
  assert.deepEqual(check(tables, { stock: 1, maxMoves: null }).warnings, ['Servono 2 tavoli da 80 × 80, ne avete 1']);
  assert.deepEqual(check(tables, { stock: 2, maxMoves: null }).warnings, []);
});

test('moves of a group are limited', () => {
  assert.deepEqual(check(joined(), { stock: null, maxMoves: 1 }).warnings, [
    'Alle 20:50: servono 2 spostamenti per G2, il limite è 1',
  ]);
  assert.deepEqual(check(joined(), { stock: null, maxMoves: 2 }).warnings, []);
  const free = check(joined());
  assert.deepEqual(free.warnings, []);
  assert.deepEqual(free.moves, [
    { at: 1250, from: [1600, 860], to: [1600, 1000] },
    { at: 1250, from: [1760, 1140], to: [1680, 1000] },
  ]);
});

test('the limit is for each group, not for the minute', () => {
  const tables = [
    at(1600, 900, { e: 1250 }),
    at(1900, 900, { e: 1250 }),
    at(1600, 1000, { p: 1, s: 1250 }),
    at(1900, 1000, { p: 2, s: 1250 }),
  ];
  const { warnings } = check(tables, { stock: null, maxMoves: 1 });
  assert.equal(warnings.filter((w) => w.includes('spostamenti')).length, 0);
});

test('a free table moved counts for the first group, by id, whose table starts then', () => {
  const tables = [
    at(1600, 900, { e: 1250 }),
    at(1600, 1000, { s: 1250 }),
    at(1900, 900, { p: 2, s: 1250 }),
    at(2100, 900, { p: 1, s: 1250 }),
  ];
  const limit = { stock: null, maxMoves: 0 };
  const text = 'Alle 20:50: servono 1 spostamenti per G1, il limite è 0';
  assert.ok(check(tables, limit).warnings.includes(text));
  assert.ok(check(tables, limit, RES.toReversed()).warnings.includes(text));
});

test('a free table moved when no group starts has no limit', () => {
  const tables = [at(1600, 900, { e: 1250 }), at(1600, 1000, { s: 1250 })];
  const out = check(tables, { stock: null, maxMoves: 0 });
  assert.deepEqual([out.warnings, out.moves.length], [[], 1]);
});

test('a table that cannot get there', () => {
  assert.deepEqual(check([at(1600, 800, { e: 1250 }), at(1900, 800, { s: 1250 })]).warnings, [LATE]);
});

test('a group still at the table is in the way, one that has left is not', () => {
  // The table of G1 stands across the whole square the free table can slide in.
  const tables = [at(1700, 560, { p: 1, k: 8, rot: 1 }), at(1600, 800, { e: 1249 }), at(1800, 800, { s: 1249 })];
  const text = 'Alle 20:49: un tavolo non può arrivare al suo posto';
  assert.ok(check(tables).warnings.includes(text));
  const later = tables.map((t) => ({ ...t, e: t.e && 1250, s: t.s && 1250 }));
  assert.ok(!check(later).warnings.includes(LATE));
});

test('a table set up exactly as its own group arrives is not in its own way', () => {
  const tables = [at(1600, 900, { e: 1260 }), at(1600, 1000, { p: 2, s: 1260 })];
  const out = check(tables);
  assert.deepEqual([out.warnings, out.moves.length], [[], 1]);
});

test('without setup times the warnings are those of analyze', () => {
  const env = makeEnv({}, RES);
  const tables = [
    at(1600, 800, { p: 1 }),
    at(1600, 800),
    at(0, 0),
    at(1800, 800, { p: 2 }),
    at(1460, 900, { k: 8, rot: 1 }),
  ];
  const a = analyze(tables, env);
  const expected = [...a.msgs, ...a.V.flatMap((v, i) => v.map((m) => `${a.g[i].id}: ${m}`))];
  assert.ok(a.msgs.length > 0 && expected.length > a.msgs.length);
  assert.deepEqual(checkEvening(tables, RES, env, SIM, NONE).warnings, expected);
});

test('the default layout has no warnings', () => {
  const url = new URL('../../tests/golden/results/default-17-groups-127-people.json', import.meta.url);
  const tables = layoutFromText(JSON.stringify(JSON.parse(readFileSync(url, 'utf8')).layout));
  assert.equal(tables.length, 17);
  const env = makeEnv();
  const { warnings } = checkEvening(tables, [], env, SIM, NONE);
  assert.equal(warnings.length, countWarnings(analyze(tables, env)));
  assert.equal(warnings.length, 0);
});

test('before opening tables move freely, from the opening minute they do not', () => {
  // 19:30 is minute 1170. One table goes three metres, another one metre to G2.
  const changeAt = (minute) => [
    at(1600, 800, { e: minute }),
    at(1900, 800, { s: minute }),
    at(1600, 1100, { e: minute }),
    at(1600, 1200, { p: 2, s: minute }),
  ];
  const limit = { stock: null, maxMoves: 0 };
  const before = check(changeAt(1169), limit);
  assert.deepEqual(before.warnings, []);
  assert.deepEqual(before.moves, [{ at: 1169, from: [1600, 1100], to: [1600, 1200] }]);
  assert.deepEqual(check(changeAt(1170), limit).warnings, [
    'Alle 19:30: un tavolo non può arrivare al suo posto',
    'Alle 19:30: servono 1 spostamenti per G2, il limite è 0',
  ]);
});

test('a group arriving that minute at a table already standing is in the way', () => {
  // The table of G2, who arrives at 21:00, stands across the way of the free table.
  const changeAt = (minute) => [
    at(1700, 560, { p: 2, k: 8, rot: 1 }),
    at(1600, 800, { e: minute }),
    at(1800, 800, { s: minute }),
  ];
  assert.ok(check(changeAt(1260)).warnings.includes('Alle 21:00: un tavolo non può arrivare al suo posto'));
  assert.ok(!check(changeAt(1259)).warnings.includes('Alle 20:59: un tavolo non può arrivare al suo posto'));
});
