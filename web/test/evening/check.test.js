import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { analyze, countWarnings } from '../../src/checks/analyze.js';
import { checkEvening } from '../../src/evening/check.js';
import { interval, moments } from '../../src/evening/timeline.js';
import { seeded } from '../../src/reservations/generate.js';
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
  assert.deepEqual(check(tables), {
    warnings: [],
    general: [],
    byTable: [[], []],
    moves: [],
    moments: moments(tables),
  });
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

test('a group arrived late keeps its own table: the next one is not ready', () => {
  // G1 sits down at 19:45 and the table is ready again at 21:05, after G2 is due.
  const tables = [at(1600, 800, { p: 1, e: 1260 }), at(1600, 800, { p: 2, s: 1260 })];
  const said = (marks) => check(tables, NONE, [{ ...RES[0], ...marks }, RES[1]]).warnings;
  const next = ['G2: il suo tavolo non è pronto alle 21:00'];
  assert.deepEqual(said({ arr: 1185 }), next);
  // Gone, but too late all the same.
  assert.deepEqual(said({ arr: 1185, left: 1245 }), next);
  // Ready just in time for G2.
  assert.deepEqual(said({ arr: 1180 }), []);
});

test('a next group already seated or gone is not named: the one after it is', () => {
  const reservations = [{ ...RES[0], arr: 1185 }, RES[1], { id: 3, n: 'G3', t: '21:30', d: 60, p: 4 }];
  const tables = [
    at(1600, 800, { p: 1, e: 1260 }),
    at(1600, 800, { p: 2, s: 1260, e: 1270 }),
    at(1600, 800, { p: 3, s: 1270 }),
  ];
  const notReady = (marks, records = tables) =>
    check(records, NONE, [reservations[0], { ...RES[1], ...marks }, reservations[2]]).warnings.filter((w) =>
      w.includes('non è pronto'),
    );
  for (const marks of [{ arr: 1262 }, { left: 1200 }]) {
    assert.deepEqual(notReady(marks, tables.slice(0, 2)), []);
  }
  // G3 is due at 21:30, when the table is ready: move it a little earlier.
  const early = { ...reservations[2], t: '21:04' };
  for (const marks of [{ arr: 1262 }, { left: 1200 }]) {
    assert.deepEqual(
      check(tables, NONE, [reservations[0], { ...RES[1], ...marks }, early]).warnings.filter((w) =>
        w.includes('non è pronto'),
      ),
      ['G3: il suo tavolo non è pronto alle 21:04'],
    );
  }
});

test('a next group arrived while the one before is still at the table waits for it', () => {
  const tables = [at(1600, 800, { p: 1, e: 1260 }), at(1600, 800, { p: 2, s: 1260 })];
  const reservations = [
    { ...RES[0], arr: 1200, d: 90 },
    { ...RES[1], arr: 1262 },
  ];
  const sim = { ...SIM, now: 1264 };
  const { warnings } = checkEvening(tables, reservations, makeEnv({}, reservations), sim, NONE);
  assert.deepEqual(warnings, ['G2: il suo tavolo non è pronto alle 21:02']);
});

test('a table divided between two groups at the same time: both are named', () => {
  const reservations = [{ ...RES[0], arr: 1185 }, RES[1], { ...RES[1], id: 3, n: 'G3' }];
  const tables = [
    at(1600, 800, { k: 2, p: 1, e: 1260 }),
    at(1600, 800, { p: 2, s: 1260 }),
    at(1680, 800, { p: 3, s: 1260 }),
  ];
  assert.deepEqual(
    check(tables, NONE, reservations).warnings.filter((w) => w.includes('non è pronto')),
    ['G2: il suo tavolo non è pronto alle 21:00', 'G3: il suo tavolo non è pronto alle 21:00'],
  );
});

test('nobody is named when no group follows the one at the table', () => {
  const reservations = [{ ...RES[0], arr: 1185 }];
  const { warnings } = check([at(1600, 800, { p: 1, e: 1260 })], NONE, reservations);
  assert.deepEqual(
    warnings.filter((w) => w.includes('non è pronto')),
    [],
  );
});

test('a group arrived before its table was set up still is not ready for it', () => {
  const tables = [at(1600, 800, { p: 1, s: 1170 })];
  const { warnings } = check(tables, NONE, [{ ...RES[0], arr: 1160 }]);
  assert.ok(warnings.includes('G1: il suo tavolo non è pronto alle 19:20'));
});

test('a group without a readable time gets no time warning', () => {
  const res = [{ ...RES[0], t: '' }, RES[1]];
  const tables = [at(1600, 800, { p: 1, e: 1240 }), at(1600, 800, { p: 1, s: 1240 })];
  assert.deepEqual(check(tables, NONE, res).warnings, []);
});

test('a group without a readable time never counts as seated', () => {
  // The table of G1 stands across the way of a table sliding to G2 at 20:00.
  const tables = [at(1700, 560, { p: 1, k: 8, rot: 1 }), at(1600, 800, { e: 1200 }), at(1800, 800, { p: 2, s: 1200 })];
  const text = 'Alle 20:00: un tavolo non può arrivare al suo posto';
  assert.ok(check(tables).warnings.includes(text));
  const out = check(tables, NONE, [{ ...RES[0], t: '' }, RES[1]]);
  assert.ok(!out.warnings.includes(text));
  assert.equal(out.moves.length, 1);
});

test('a setup time that is not a number is not ready', () => {
  for (const fields of [{ s: NaN }, { e: NaN }]) {
    const { warnings } = check([at(1600, 800, { p: 1, ...fields })]);
    assert.ok(warnings.includes('G1: il suo tavolo non è pronto alle 19:30'));
  }
});

test('more modules than the restaurant owns give one line, with the highest count', () => {
  const growing = [at(1600, 800), at(1900, 800), at(1600, 1100, { s: 1250 })];
  const owned = (stock) => check(growing, { stock, maxMoves: null }).warnings.filter((w) => w.startsWith('Servono'));
  assert.deepEqual(owned(1), ['Servono 3 tavoli da 80 × 80, ne avete 1']);
  assert.deepEqual(owned(3), []);
});

/** The same answer with the layouts of an earlier evening as with none. */
function assertShares(earlier, tables) {
  const env = makeEnv({}, RES);
  const layouts = new Map();
  checkEvening(earlier, RES, env, SIM, NONE, layouts);
  const out = checkEvening(tables, RES, env, SIM, NONE, layouts);
  assert.deepEqual(out, checkEvening(tables, RES, env, SIM, NONE));
  return out;
}

test('a shared layout is not taken for one that differs only in the heads', () => {
  // Nine tables in three rows: with head chairs some of them are shut in.
  const block = (h) => [1600, 1735, 1870].flatMap((x) => [700, 825, 950].map((y) => at(x, y, { h: [h, h] })));
  const unreached = (out) => out.byTable.flat().filter((m) => m.startsWith('Non raggiungibile')).length;
  assert.equal(unreached(assertShares(block(1), block(0))), 0);
  assert.equal(unreached(assertShares(block(0), block(1))), 2);
});

test('a shared layout is not taken for the same tables in another order', () => {
  // Eight tables around the ninth: only the full run says that nobody reaches it.
  const ring = [1600, 1725, 1850].flatMap((x) =>
    [800, 935, 1070].map((y) => at(x, y, { h: x === 1725 ? [0, 0] : [1, 1] })),
  );
  const middle = ring.splice(4, 1)[0];
  const { byTable } = assertShares([...ring, middle], [middle, ...ring]);
  assert.ok(byTable[0].includes('Non raggiungibile con un passaggio da 35 cm'));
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
  const { warnings, moves } = check(tables, { stock: null, maxMoves: 1 });
  assert.equal(moves.length, 2);
  assert.equal(warnings.filter((w) => w.includes('spostamenti')).length, 0);
});

test('the moves of a divided group add up over the evening', () => {
  const part = (x, minute) => [at(x, 900, { e: minute }), at(x, 1000, { p: 2, s: minute })];
  const limit = { stock: null, maxMoves: 1 };
  const two = [...part(1600, 1250), ...part(1900, 1255)];
  assert.deepEqual(check(two, limit).warnings, ['Alle 20:55: servono 2 spostamenti per G2, il limite è 1']);
  assert.deepEqual(check([...two, ...part(2150, 1258)], limit).warnings, [
    'Alle 20:55: servono 3 spostamenti per G2, il limite è 1',
  ]);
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

test('during service a table moves only when the table of a group starts', () => {
  const chain = (last) => [
    at(1600, 700, { e: 1240 }),
    at(1600, 900, { s: 1240, e: 1241 }),
    at(1600, 1100, { s: 1241, ...last }),
  ];
  const carried = (out) => out.warnings.filter((w) => w.startsWith('Alle'));
  const first = 'Alle 20:40: un tavolo non può arrivare al suo posto';
  assert.deepEqual(carried(check(chain({ p: 2 }))), [first]);
  const free = check(chain({}), { stock: null, maxMoves: 0 });
  assert.deepEqual(carried(free), [first, 'Alle 20:41: un tavolo non può arrivare al suo posto']);
  assert.equal(free.moves.length, 2);
});

test('a table that cannot get there', () => {
  assert.deepEqual(check([at(1600, 800, { e: 1250 }), at(1900, 800, { s: 1250 })]).warnings, [LATE]);
});

test('a group still at the table is in the way, one that has left is not', () => {
  // The table of G1 stands across the whole square the free table can slide in.
  const changeAt = (minute) => [
    at(1700, 560, { p: 1, k: 8, rot: 1 }),
    at(1600, 800, { e: minute }),
    at(1800, 800, { p: 2, s: minute }),
  ];
  assert.ok(check(changeAt(1249)).warnings.includes('Alle 20:49: un tavolo non può arrivare al suo posto'));
  assert.ok(!check(changeAt(1250)).warnings.includes(LATE));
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
  // The table of G2, who arrives at 21:00, stands across the way of a table sliding to G3.
  const res = [...RES, { id: 3, n: 'G3', t: '23:00', d: 60, p: 4 }];
  const changeAt = (minute) => [
    at(1700, 560, { p: 2, k: 8, rot: 1 }),
    at(1600, 800, { e: minute }),
    at(1800, 800, { p: 3, s: minute }),
  ];
  const warnings = (minute) => check(changeAt(minute), NONE, res).warnings;
  assert.ok(warnings(1260).includes('Alle 21:00: un tavolo non può arrivare al suo posto'));
  assert.ok(!warnings(1259).includes('Alle 20:59: un tavolo non può arrivare al suo posto'));
});

test('the room is free to set up only until the first group with a table arrives', () => {
  // Both groups come before the opening at 19:30; G1 is seated at 12:30.
  const res = [
    { ...RES[0], t: '12:30' },
    { ...RES[1], t: '13:30' },
  ];
  const changeAt = (minute) => [
    at(2100, 1300, { p: 1 }),
    at(1600, 800, { e: minute }),
    at(1900, 800, { s: minute }),
    at(1600, 1100, { e: minute }),
    at(1600, 1200, { p: 2, s: minute }),
  ];
  const limit = { stock: null, maxMoves: 0 };
  assert.deepEqual(check(changeAt(749), limit, res).warnings, []);
  assert.deepEqual(check(changeAt(750), limit, res).warnings, [
    'Alle 12:30: un tavolo non può arrivare al suo posto',
    'Alle 12:30: servono 1 spostamenti per G2, il limite è 0',
  ]);
});

test('a divided group is checked for seats only while it holds its tables', () => {
  const res = [{ ...RES[0], p: 8 }];
  const seats = (fields) =>
    check([at(1600, 800, { p: 1 }), at(1900, 800, { p: 1, ...fields })], NONE, res).warnings.filter((w) =>
      w.includes('posti'),
    );
  // G1 holds its tables from 19:30 to 20:50.
  assert.deepEqual(seats({ e: 1260 }), []);
  assert.deepEqual(seats({ s: 1160 }), []);
  assert.deepEqual(seats({ e: 1200 }), ['Q1: G1: servono 8 posti, ce ne sono 4']);
  assert.deepEqual(seats({ s: 1200 }), ['Q1: G1: servono 8 posti, ce ne sono 4']);
});

test('the texts of each record are given by its index, without the table name', () => {
  const tables = [at(2100, 800), at(1600, 800), at(1600, 800), at(2100, 1300, { s: 1100 })];
  const { byTable, warnings } = check(tables);
  assert.deepEqual(byTable, [[], ['Sovrapposto a Q2'], ['Sovrapposto a Q1'], []]);
  assert.deepEqual(warnings, ['Q1: Sovrapposto a Q2', 'Q2: Sovrapposto a Q1']);
});

/** A random evening, faulty on purpose: overlaps, walls, narrow passages, divided groups, blocked aisles. */
function randomEvening(seed) {
  const rnd = seeded(seed);
  const int = (n) => Math.floor(rnd() * n);
  const hm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const res = Array.from({ length: 6 }, (_, i) => ({
    id: i + 1,
    n: `G${i + 1}`,
    t: rnd() < 0.1 ? '' : hm(1170 + 5 * int(36)),
    d: 60,
    p: 2 + int(14),
  }));
  const tables = Array.from({ length: 9 }, () => {
    const spot = rnd() < 0.5 ? [1460 + 5 * int(150), 660 + 5 * int(160)] : [5 * int(470), 5 * int(130)];
    const s = rnd() < 0.3 ? 1170 + 5 * int(24) : undefined;
    const e = rnd() < 0.3 ? (s ?? 1170) + 5 * int(30) : undefined;
    return at(...spot, { k: 1 + int(5), rot: int(2), p: rnd() < 0.3 ? null : 1 + int(6), s, e });
  });
  return { res, tables };
}

/** The texts of analyze when it runs in full at every moment. */
function everyMoment(tables, res, env) {
  const warnings = new Set();
  const byTable = tables.map(() => new Set());
  for (const span of moments(tables)) {
    const list = span.idx.map((i) => {
      const t = tables[i];
      const group = res.find((r) => r.id === t.p);
      const time = group && interval(group, SIM);
      return !time || (span.from < time.ready && time.from < span.to) ? t : { ...t, p: null };
    });
    const { g, V, msgs } = analyze(list, env);
    msgs.forEach((m) => warnings.add(m));
    V.forEach((v, i) =>
      v.forEach((m) => {
        warnings.add(`${g[i].id}: ${m}`);
        byTable[span.idx[i]].add(m);
      }),
    );
  }
  return { warnings: [...warnings], byTable: byTable.map((texts) => [...texts]) };
}

test('one full check per layout of the room gives the texts of a full check at every moment', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 30; seed++) {
    const { res, tables } = randomEvening(seed);
    const env = makeEnv({ zones: [[75, 75, 210, 440]] }, res);
    const expected = everyMoment(tables, res, env);
    const out = checkEvening(tables, res, env, SIM, NONE);
    assert.deepEqual(out.warnings.slice(0, expected.warnings.length), expected.warnings, `seed ${seed}`);
    for (const w of out.warnings.slice(expected.warnings.length)) assert.match(w, /^Alle |non è pronto/);
    assert.deepEqual(out.byTable, expected.byTable, `seed ${seed}`);
    for (const w of expected.warnings) seen.add(w.replace(/^\w+\d*: |\d+/g, ''));
  }
  // The evenings must reach the texts that depend on the groups and those of the slow part.
  for (const part of ['servono', 'sale diverse', 'Non raggiungibile', 'Ingresso', 'Sovrapposto', 'Fuori sala']) {
    assert.ok(
      [...seen].some((w) => w.includes(part)),
      part,
    );
  }
});

test('the texts that name no table are also given on their own', () => {
  // Two tables on the same place, one too few modules, a table set up late.
  const tables = [at(1600, 800, { p: 1, s: 1180 }), at(1600, 800)];
  const out = check(tables, { stock: 1, maxMoves: null });
  assert.deepEqual(
    out.general,
    [
      'Servono 2 tavoli da 80 × 80, ne avete 1',
      'G1: il suo tavolo non è pronto alle 19:30',
      'Alle 19:40: un tavolo non può arrivare al suo posto',
    ].filter((w) => out.warnings.includes(w)),
  );
  assert.ok(out.general.length >= 2);
  assert.deepEqual(
    out.warnings.filter((w) => !out.general.includes(w)),
    ['Q1: Sovrapposto a Q2', 'Q2: Sovrapposto a Q1'],
  );
});

test('the layouts analysed for one evening serve another and change no result', () => {
  const env = makeEnv({}, RES);
  const layouts = new Map();
  const evenings = [
    joined(),
    [at(1600, 800, { p: 1, e: 1250 }), at(1600, 800, { p: 2, s: 1250 })],
    [at(1600, 800, { p: 1 }), at(1600, 800, { p: 2 })],
    [at(1600, 800, { p: 1 }), at(1780, 800)],
  ];
  for (const tables of [...evenings, ...evenings]) {
    const alone = checkEvening(tables, RES, env, SIM, NONE);
    assert.deepEqual(checkEvening(tables, RES, env, SIM, NONE, layouts), alone);
  }
  const { size } = layouts;
  assert.ok(size > 1);
  // Another reservation on the same tables: nothing more to analyse.
  const larger = [{ ...RES[0], p: 12 }, RES[1]];
  const other = makeEnv({}, larger);
  const shared = checkEvening(evenings[1], larger, other, SIM, NONE, layouts);
  assert.deepEqual(shared, checkEvening(evenings[1], larger, other, SIM, NONE));
  assert.ok(shared.warnings.length);
  assert.equal(layouts.size, size);
});

test('a table ready now serves a group late and not marked arrived, or gone after it', () => {
  // Booked at 19:30 for 60 minutes; the table is free from 19:45.
  const tables = [at(1600, 800, { e: 1185 }), at(1600, 800, { p: 1, s: 1185 })];
  const said = (marks, now) =>
    checkEvening(tables, [{ id: 1, n: 'G1', t: '19:30', d: 60, p: 2, ...marks }], makeEnv(), { ...SIM, now }, NONE)
      .general;
  const notReady = ['G1: il suo tavolo non è pronto alle 19:30'];
  assert.deepEqual(said({}, 1185), []);
  assert.deepEqual(said({}, 1300), []);
  assert.deepEqual(said({ arr: 1186 }, 1190), []);
  assert.deepEqual(said({ left: 1200 }, 1200), []);
  // Not there yet, and without the present minute.
  assert.deepEqual(said({}, 1180), notReady);
  assert.deepEqual(said({}, null), notReady);
});

test('who waits for a table still taken is told with the table and the time booked', () => {
  // G1, booked at 19:30 for 60 minutes, is still there at 21:00; G2 and G3 are due.
  const tables = [
    at(1600, 800, { p: 1, e: 1240 }),
    at(1600, 800, { p: 2, s: 1240, e: 1330 }),
    at(1600, 800, { p: 3, s: 1330 }),
  ];
  const res = [
    { id: 1, n: 'G1', t: '19:30', d: 60, p: 2, arr: 1170 },
    { id: 2, n: 'Gallo', t: '20:55', d: 60, p: 2 },
    { id: 3, n: 'Neri', t: '22:10', d: 60, p: 2 },
  ];
  const said = (marks, options) =>
    checkEvening(
      tables,
      [res[0], { ...res[1], ...marks }, res[2]],
      makeEnv(),
      { ...SIM, now: 1260 },
      NONE,
      new Map(),
      options,
    );
  const names = ['R5', 'R5', 'R5'];
  const out = said({}, { names });
  assert.deepEqual(out.general, ['R5: Gallo attende, prenotazione 20:55']);
  assert.deepEqual(out.waits, [{ text: 'R5: Gallo attende, prenotazione 20:55', i: 0 }]);
  // Arrived, it still waits, with the time it booked.
  assert.deepEqual(said({ arr: 1250 }, { names }).general, ['R5: Gallo attende, prenotazione 20:55']);
  // Without names, as the engine reads it, the words are those of every table not ready.
  assert.deepEqual(said({}).general, ['Gallo: il suo tavolo non è pronto alle 20:55']);
  assert.equal(said({}).waits, undefined);
});

test('a table not ready with nobody still sitting at it keeps its words', () => {
  const tables = [at(1600, 800, { p: 1, s: 1180 })];
  const out = checkEvening(tables, [{ id: 1, n: 'G1', t: '19:30', d: 60, p: 2 }], makeEnv(), SIM, NONE, new Map(), {
    names: ['R5'],
  });
  assert.ok(out.general.includes('G1: il suo tavolo non è pronto alle 19:30'));
  assert.equal(out.waits, undefined);
});

test('a group waiting for a table still taken is told so only once it is due or there', () => {
  // G1, booked at 19:30 for 60 minutes, is still there; G2 is booked at 21:00.
  const tables = [at(1600, 800, { p: 1, e: 1240 }), at(1600, 800, { p: 2, s: 1240 })];
  const g1 = { id: 1, n: 'G1', t: '19:30', d: 60, p: 2, arr: 1170 };
  const said = (now, options, marks) =>
    checkEvening(
      tables,
      [g1, { id: 2, n: 'Gallo', t: '21:00', d: 60, p: 2, ...marks }],
      makeEnv(),
      { ...SIM, now },
      NONE,
      new Map(),
      { names: ['R5', 'R5'], ...options },
    ).general;
  const waits = ['R5: Gallo attende, prenotazione 21:00'];
  const notReady = ['Gallo: il suo tavolo non è pronto alle 21:00'];
  // The minute before: Pianta says nothing, the card keeps its words.
  assert.deepEqual(said(1259, { dueOnly: true }), []);
  assert.deepEqual(said(1259), notReady);
  for (const options of [{ dueOnly: true }, {}]) {
    assert.deepEqual(said(1260, options), waits);
    assert.deepEqual(said(1250, options, { arr: 1250 }), waits);
  }
});

test('a wait the estimate alone already tells is said before its time too', () => {
  // G1 is to leave the table at 20:50, after G2 is due.
  const tables = [at(1600, 800, { p: 1, e: 1240 }), at(1600, 800, { p: 2, s: 1240 })];
  const res = [
    { id: 1, n: 'G1', t: '19:30', d: 60, p: 2, arr: 1170 },
    { id: 2, n: 'G2', t: '20:45', d: 60, p: 2 },
  ];
  const options = { names: ['R5', 'R5'], dueOnly: true };
  assert.deepEqual(checkEvening(tables, res, makeEnv(), { ...SIM, now: 1235 }, NONE, new Map(), options).general, [
    'G2: il suo tavolo non è pronto alle 20:45',
  ]);
});

// The late group of R5 left at 21:10: the table is ready again at 21:30.
const LEFT = { ...RES[0], arr: 1170, left: 1270 };
const named = (tables, reservations, now, names = tables.map(() => 'R5')) =>
  checkEvening(tables, reservations, makeEnv({}, reservations), { ...SIM, now }, NONE, new Map(), { names }).general;
const turns = () => [at(1600, 800, { p: 1, e: 1260 }), at(1600, 800, { p: 2, s: 1260 })];
const notReadyG2 = ['G2: il suo tavolo non è pronto alle 21:00'];

test('the next group is told nothing once the table left late is ready again', () => {
  const res = [LEFT, RES[1]];
  assert.deepEqual(named(turns(), res, 1289), notReadyG2);
  assert.deepEqual(named(turns(), res, 1290), []);
  assert.deepEqual(named(turns(), res, 1300), []);
  // Without the present minute, and for the engine, the words stay.
  assert.deepEqual(named(turns(), res, null), notReadyG2);
  assert.deepEqual(checkEvening(turns(), res, makeEnv({}, res), { ...SIM, now: 1300 }, NONE).general, notReadyG2);
});

test('a group arrived before its table was set up is told nothing once it is', () => {
  const tables = [at(1600, 800, { p: 1, s: 1170 })];
  const res = [{ ...RES[0], arr: 1160 }];
  // The one record makes a move of its own to 19:30: only these words are asked about.
  const said = (now) => named(tables, res, now).filter((w) => w.includes('non è pronto'));
  assert.deepEqual(said(1165), ['G1: il suo tavolo non è pronto alle 19:20']);
  assert.deepEqual(said(1170), []);
  // Set up for it, but the group before is still there: that is still told.
  const both = [at(1600, 800, { p: 1, e: 1260 }), at(1600, 800, { p: 2, s: 1260 })];
  const early = [
    { ...RES[0], arr: 1200, d: 90 },
    { ...RES[1], arr: 1255 },
  ];
  assert.deepEqual(named(both, early, 1265), ['G2: il suo tavolo non è pronto alle 20:55']);
});

test('a group that never came does not wait once its whole time is over', () => {
  // G1 is still there; G2, booked from 21:00 to 22:00, was never marked.
  const res = [{ ...RES[0], arr: 1170 }, RES[1]];
  assert.deepEqual(named(turns(), res, 1319), ['R5: G2 attende, prenotazione 21:00']);
  assert.deepEqual(named(turns(), res, 1320), []);
  // Arrived, it waits whatever the hour.
  assert.deepEqual(named(turns(), [res[0], { ...RES[1], arr: 1262 }], 1330), ['R5: G2 attende, prenotazione 21:00']);
});

test('a group that never came is not told either once the late one leaves, or while that is within its estimate', () => {
  const away = [{ ...RES[0], arr: 1170, left: 1325 }, RES[1]];
  for (const now of [1325, 1344, 1345]) assert.deepEqual(named(turns(), away, now), []);
  // G1 sat down at 20:45, and may stay until 22:15; G2 had from 21:00 to 22:00.
  const within = [{ ...RES[0], arr: 1245, d: 90 }, RES[1]];
  assert.deepEqual(named(turns(), within, 1319), notReadyG2);
  assert.deepEqual(named(turns(), within, 1320), []);
});

test('with no time to lay the table again, a group still there at the last minute is told', () => {
  const tables = turns();
  const res = [{ ...RES[0], arr: 1200, d: 90 }, RES[1]];
  const env = makeEnv({}, res);
  const said = (now) =>
    checkEvening(tables, res, env, { ...SIM, reset: 0, now }, NONE, new Map(), { names: ['R5', 'R5'] }).general;
  for (const now of [1289, 1290]) assert.deepEqual(said(now), notReadyG2);
});

test('a group arrived early sits at its table when that stands there empty, not when it is still to be joined', () => {
  const left = { ...RES[0], arr: 1170, left: 1210 };
  const early = { ...RES[1], arr: 1230 };
  assert.deepEqual(named(turns(), [left, early], 1230), []);
  // Somebody is still there.
  assert.deepEqual(named(turns(), [{ ...left, left: undefined, d: 90 }, early], 1230), [
    'G2: il suo tavolo non è pronto alle 20:30',
  ]);
  const said = named(joined(), [left, early], 1230, ['R5', 'R6', 'R5']);
  assert.ok(said.includes('G2: il suo tavolo non è pronto alle 20:30'), said.join());
  // The engine reads the words as before, whatever the minute.
  const tables = [at(1600, 800, { p: 1, s: 1170 })];
  const res = [{ ...RES[0], arr: 1160 }];
  const words = checkEvening(tables, res, makeEnv({}, res), { ...SIM, now: 1200 }, NONE).general;
  assert.ok(words.includes('G1: il suo tavolo non è pronto alle 19:20'), words.join());
});
