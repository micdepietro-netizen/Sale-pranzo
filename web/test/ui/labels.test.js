import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze } from '../../src/checks/analyze.js';
import { buildFloor } from '../../src/plan/floor.js';
import { DEFAULT_SPACING } from '../../src/state/defaults.js';
import {
  allDistances,
  fitLabel,
  fitSingle,
  markCorner,
  momentText,
  passagesOf,
  pickDistances,
  problems,
  tableProblems,
  tableText,
  withGrid,
  zoomStep,
} from '../../src/ui/plan/labels.js';

const res = [{ id: 1, n: 'Rossi', p: 10 }];
const resById = (id) => res.find((r) => r.id === id);
const text = (t, n, tables = [t]) => tableText(t, { id: 'Q2', n }, tables, resById);

test('a full table shows the people once', () => {
  assert.deepEqual(text({ p: 1 }, 10), { id: 'Q2', count: '10', group: 'Rossi', part: '', locked: false });
});

test('spare seats show people and seats', () => {
  res[0].p = 6;
  assert.equal(text({ p: 1 }, 8).count, '6/8');
  res[0].p = 10;
});

test('a table with no reservation shows its seats', () => {
  assert.deepEqual(text({ p: null }, 4), { id: 'Q2', count: '4 posti', group: '', part: '', locked: false });
  assert.equal(text({ p: 99 }, 4).group, '');
});

test('a group on two tables says which part this is', () => {
  const tables = [
    { p: 1, pp: 6 },
    { p: 1, pp: 4 },
  ];
  assert.deepEqual(
    tables.map((t) => [text(t, 6, tables).count, text(t, 6, tables).part]),
    [
      ['6', '1/2'],
      ['4/6', '2/2'],
    ],
  );
});

test('a divided group with no people per table shows the seats', () => {
  const tables = [{ p: 1 }, { p: 1 }];
  assert.equal(text(tables[0], 8, tables).count, '8 posti');
});

test('a fixed table is marked', () => {
  assert.equal(text({ p: 1, lock: true }, 10).locked, true);
});

// Every character half an em wide.
const measure = (s) => Array.from(s).length / 2;
const label = { id: 'Q2', count: '10', group: 'Rossi', part: '' };

test('a short group name is written whole', () => {
  const fit = fitLabel(label, 320, false, measure);
  assert.deepEqual([fit.group, fit.name, fit.second], ['Rossi', 36, 33]);
});

test('a long group name is cut until it fits, keeping the part', () => {
  const fit = fitLabel({ ...label, group: 'W'.repeat(40), part: '1/2' }, 160, false, measure);
  assert.match(fit.group, /^W+… 1\/2$/);
  assert.ok(measure(fit.group) * 29 <= 152);
  assert.ok(measure(fit.group + 'W') * 29 > 152);
});

test('the lock takes its room from the text', () => {
  const long = { ...label, count: '6 posti' };
  assert.ok(fitLabel(long, 160, true, measure).name < fitLabel(long, 160, false, measure).name);
});

const even = (text) => text.length * 0.6;

test('a one module table writes the people under its name, or its seats', () => {
  const line = (count) => fitSingle({ id: 'R7', count, locked: false }, even).group;
  assert.equal(line('4'), '4');
  assert.equal(line('3/4'), '3/4');
  assert.equal(line('4 posti'), '4');
});

test('on a one module table both lines shrink to fit, and the name leaves the lock its corner', () => {
  const free = fitSingle({ id: 'R7', count: '4', locked: false }, even);
  assert.deepEqual([free.name, free.second], [36, 33]);
  const long = fitSingle({ id: 'R100', count: '100/100', locked: false }, even);
  assert.equal(long.name, 58 / even('R100'), 'two digits keep off the edges');
  assert.equal(long.second, 72 / even('100/100'));
  const fixed = fitSingle({ id: 'R12', count: '4', locked: true }, even);
  assert.deepEqual([fixed.name, fixed.second], [48 / even('R12'), 33]);
});

test('from the tenth table on a name of one module is smaller, and no other', () => {
  const name = (id) => fitSingle({ id, count: '4', locked: false }, (text) => text.length * 0.64).name;
  assert.equal(name('Q9'), 36);
  assert.equal(name('Q10'), 58 / (3 * 0.64));
});

test('one seat is said in the singular', () => {
  assert.equal(text({ p: null }, 1).count, '1 posto');
  const free = momentText({ id: 'Q2', m: [[0, 0]], n: 1 }, { state: 'free' });
  assert.equal(free.say, 'Q2, 1 posto, libero');
});

/** A distance label centered on x, y. */
const quote = (x, y, cm, { bad = false, tables = [0, 1] } = {}) => ({
  x1: x - 10,
  y1: y,
  x2: x + 10,
  y2: y,
  cm,
  bad,
  tables,
});
const cms = (all, options) => pickDistances(all, { road: false, selected: -1, k: 0.4, ...options }).map((d) => d.cm);

test('with no problem, no road and nothing touched, no distance is shown', () => {
  assert.deepEqual(cms([quote(0, 0, 45), quote(500, 0, 79)]), []);
});

test('a bad distance is always shown', () => {
  assert.deepEqual(cms([quote(0, 0, 45), quote(500, 0, 20, { bad: true })]), [20]);
});

test('the touched table shows its distances up to 90 cm', () => {
  const all = [quote(0, 0, 90), quote(500, 0, 114), quote(900, 0, 45, { tables: [2] })];
  assert.deepEqual(cms(all, { selected: 1 }), [90]);
});

test('the road shows every distance up to 90 cm', () => {
  const all = [quote(0, 0, 90), quote(500, 0, 114), quote(900, 0, 45, { tables: [2] })];
  assert.deepEqual(cms(all, { road: true }), [45, 90]);
});

test('of two labels on the same spot the smaller stays, and a bad one over it', () => {
  assert.deepEqual(cms([quote(0, 0, 79), quote(5, 5, 45)], { road: true }), [45]);
  assert.deepEqual(cms([quote(0, 0, 20), quote(5, 5, 45, { bad: true })], { road: true }), [45]);
});

test('labels apart at a near zoom are both shown, and overlap at a far one', () => {
  const all = [quote(0, 0, 45), quote(60, 0, 50)];
  assert.equal(cms(all, { road: true, k: 0.6 }).length, 2);
  assert.equal(cms(all, { road: true, k: 0.2 }).length, 1);
});

const box = (x, y, w, h) => [x, y, w, h];
const geom = (grp, x, y) => ({ grp, r: 2, ch: [], fp: [box(x, y, 100, 100)], bb: box(x, y, 100, 100) });

test('distances between tables and to the walls, as data', () => {
  const g = [geom(0, 1600, 800), geom(1, 1720, 800)];
  const all = allDistances(g, { seat: 45 });
  assert.deepEqual(
    all.filter((d) => d.tables.length === 2),
    [{ x1: 1700, y1: 850, x2: 1720, y2: 850, cm: 20, bad: true, tables: [0, 1] }],
  );
  // 1600 is 143 cm from the left wall of Quadrata, too far to be written.
  const walls = allDistances([geom(0, 1500, 900)], { seat: 45 });
  assert.deepEqual(walls, [{ x1: 1457, y1: 950, x2: 1500, y2: 950, cm: 43, bad: false, tables: [0] }]);
});

/** What analyze says, for tables called Q2, Q3 and Q4. */
function check({ V = [], msgs = [], res = [], tables = [{}, {}, {}], unplaced = [], autoSplit = [] }) {
  const g = tables.map((_, i) => ({ id: 'Q' + (i + 2) }));
  return problems({
    S: { tables, res, p: {} },
    A: { g, V: tables.map((_, i) => V[i] ?? []), msgs },
    unplaced,
    autoSplit,
  });
}

test('the two lines about one passage become one', () => {
  const list = check({
    V: [['Solo 20 cm di passaggio verso Q3'], ['Solo 20 cm di passaggio verso Q2']],
  });
  assert.deepEqual(list, [
    { ok: false, text: 'Q2 e Q3: solo 20 cm di passaggio', short: 'Q2 e Q3: solo 20 cm', tables: [0, 1] },
  ]);
});

test('the two names are in their order, not in that of the list', () => {
  const g = [{ id: 'Q10' }, { id: 'Q2' }];
  const V = [['Solo 20 cm di passaggio verso Q2'], ['Solo 20 cm di passaggio verso Q10']];
  const [one] = problems({
    S: { tables: [{}, {}], res: [], p: {} },
    A: { g, V, msgs: [] },
    unplaced: [],
    autoSplit: [],
  });
  assert.equal(one.short, 'Q2 e Q10: solo 20 cm');
});

test('a divided group is information, a group without room is a problem, and problems come first', () => {
  const res = [
    { id: 1, n: 'Rossi', p: 14 },
    { id: 2, n: 'Bianchi', p: 50 },
  ];
  const list = check({ res, tables: [{ p: 1 }, { p: 1 }], unplaced: [2], autoSplit: [[1, 2]] });
  assert.deepEqual(
    list.map((p) => [p.ok, p.short, p.tables]),
    [
      [false, 'Senza posto: Bianchi', []],
      [true, 'Rossi: diviso in 2 tavoli', [0, 1]],
    ],
  );
  assert.match(list[0].text, /^Non c’è posto per Bianchi \(50 persone\)\. I tavoli/);
});

test('every kind of message has a short form under 28 characters', () => {
  const name = 'Compleanno di Massimiliano';
  const res = [
    { id: 1, n: name, p: 8 },
    { id: 2, n: 'Verdi', p: 4 },
  ];
  const long = [
    { id: 'R12', message: 'Fuori sala o sopra un muro' },
    { id: 'R12', message: 'Occupa una zona da lasciare libera' },
    { id: 'R12', message: 'Sedie a meno di 30 cm dal muro: dietro non si passa' },
    { id: 'R12', message: 'Non raggiungibile con un passaggio da 35 cm' },
    { id: 'R12', message: `I tavoli di ${name} sono in sale diverse` },
    { id: 'R12', message: `${name}: servono 8 posti, ce ne sono 6 su 2 tavoli` },
    { id: 'R12', message: 'Sovrapposto a Q2' },
    { id: 'R12', message: 'Solo 20 cm di passaggio verso Q2' },
    { id: 'R12', message: 'Qualcosa di nuovo' },
  ];
  const shorts = long.map(({ id, message }) => {
    const g = [{ id }, { id: 'Q2' }];
    const S = { tables: [{ p: 1 }, { p: 2 }], res, p: {} };
    const [one] = problems({ S, A: { g, V: [[message], []], msgs: [] }, unplaced: [], autoSplit: [] });
    assert.equal(one.ok, false);
    return one.short;
  });
  assert.deepEqual(shorts, [
    'R12: fuori sala',
    'R12: in zona libera',
    'R12: sedie troppo al muro',
    'R12: non raggiungibile',
    'Compleanno d…: sale diverse',
    'Compleanno…: mancano posti',
    'Q2 e R12: sovrapposti',
    'Q2 e R12: solo 20 cm',
    'R12: da controllare',
  ]);
  const general = [
    'Ingresso Rettangolare: meno di 90 cm liberi',
    'Ingresso Quadrata: meno di 90 cm liberi',
    'La corsia da 90 cm dall’ingresso Quadrata non arriva in Rettangolare',
    'La corsia da 90 cm dall’ingresso Quadrata non arriva in Saletta',
    'Qualcosa di nuovo',
  ].map((m) => check({ msgs: [m] })[0].short);
  assert.deepEqual(general, [
    'Ingresso Rettang. stretto',
    'Ingresso Quadrata stretto',
    'Rettangolare senza corsia',
    'Saletta senza corsia',
    'Pianta: da controllare',
  ]);
  const placing = [
    check({ res, unplaced: [1] })[0],
    check({ res, unplaced: [], tables: [{ p: 2 }] })[0],
    check({ res: [...res, { id: 3, n: 'Neri', p: 2 }], tables: [{ p: 2 }] })[0],
    check({ res, tables: [{ p: 1 }, { p: 1 }, { p: 1 }], autoSplit: [[1, 3]] }).find((p) => p.ok),
  ].map((p) => p.short);
  assert.deepEqual(placing, [
    'Senza posto: Compleanno di…',
    'Senza tavolo: Compleanno d…',
    '2 gruppi senza tavolo',
    'Compleanno di…: diviso in 3',
  ]);
  for (const s of [...shorts, ...general, ...placing]) assert.ok(s.length < 28, s);
});

test('a message about the group of several tables is one problem', () => {
  const res = [{ id: 1, n: 'Rossi', p: 20 }];
  const message = 'Rossi: servono 20 posti, ce ne sono 8 su 2 tavoli';
  const list = check({ res, tables: [{ p: 1 }, { p: 1 }], V: [[message], [message]] });
  assert.deepEqual(list, [{ ok: false, text: message, short: 'Rossi: mancano posti', tables: [0, 1] }]);
});

test('during a drag what needs the grid stays as it was', () => {
  const full = { g: [], msgs: ['Ingresso Quadrata: meno di 90 cm liberi'], V: [['Fuori sala o sopra un muro'], []] };
  full.V[1].push('Non raggiungibile con un passaggio da 35 cm');
  const light = { g: [1, 2], msgs: [], V: [['Solo 1 cm di passaggio verso Q3'], []] };
  assert.deepEqual(withGrid(light, full), {
    g: [1, 2],
    msgs: full.msgs,
    V: [['Solo 1 cm di passaggio verso Q3'], ['Non raggiungibile con un passaggio da 35 cm']],
  });
});

test('two groups with the same name and the same shortage are two problems', () => {
  const res = [
    { id: 1, n: 'Rossi', p: 20 },
    { id: 2, n: 'Rossi', p: 20 },
  ];
  const message = 'Rossi: servono 20 posti, ce ne sono 8';
  const list = check({ res, tables: [{ p: 1 }, { p: 2 }], V: [[message], [message]] });
  assert.deepEqual(
    list.map((p) => p.tables),
    [[0], [1]],
  );
});

test('a reservation that no longer exists is not spoken of', () => {
  const res = [{ id: 1, n: 'Rossi', p: 4 }];
  assert.deepEqual(check({ res, tables: [{ p: 1 }], unplaced: [7], autoSplit: [[8, 2]] }), []);
});

/** Two tables of one module each, the second dx centimeters to the right. */
const pair = (dx) => [0, dx].map((x, grp) => ({ ...geom(grp, 1600 + x, 800), m: [box(1620 + x, 820, 60, 60)] }));
const between = (g) => allDistances(g, { seat: 45 }).filter((d) => d.tables.length === 2);

test('tables that touch have a bad 0 at the middle of the contact', () => {
  assert.deepEqual(between(pair(100)), [{ x1: 1700, y1: 850, x2: 1700, y2: 850, cm: 0, bad: true, tables: [0, 1] }]);
  // Chairs that cross, with the tables apart, are a contact too.
  assert.deepEqual(between(pair(90)), [{ x1: 1695, y1: 850, x2: 1695, y2: 850, cm: 0, bad: true, tables: [0, 1] }]);
});

test('tables that overlap have no number', () => {
  assert.deepEqual(between(pair(30)), []);
});

test('the zoom steps are never above the zoom and keep the size of the labels', () => {
  for (const k of [0.1, 0.3, 0.49, 0.5, 0.501, 0.53, 0.8, 1.6]) {
    const step = zoomStep(k);
    assert.ok(step <= k && step > k / 1.11, `${k} ${step}`);
    assert.equal(step > 0.5, k > 0.5, String(k));
  }
  assert.equal(zoomStep(0.3), zoomStep(0.305));
});

test('a divided group is counted as it is now, and no longer once on one table', () => {
  const res = [{ id: 1, n: 'Rossi', p: 40 }];
  const notes = (tables) => check({ res, tables, autoSplit: [[1, 5]] }).filter((p) => p.ok);
  assert.equal(notes([{ p: 1 }, { p: 1 }, {}])[0].short, 'Rossi: diviso in 2 tavoli');
  assert.match(notes([{ p: 1 }, { p: 1 }, { p: 1 }])[0].text, /diviso in 3 tavoli/);
  assert.deepEqual(notes([{ p: 1 }, {}]), []);
  assert.deepEqual(notes([]), []);
});

test('a group that has a table is not without room', () => {
  const res = [{ id: 1, n: 'Rossi', p: 4 }];
  assert.deepEqual(check({ res, tables: [{ p: 1 }], unplaced: [1] }), []);
});

const at = (x, y) => ({ x, y, sh: 'I', k: 1, a: 0, rot: 0, mir: 0, h: [1, 1], in: 1, p: null });

test('a light analysis in which no table moved keeps the passages of the full one', () => {
  const env = { p: { ...DEFAULT_SPACING }, floor: buildFloor(DEFAULT_SPACING), zones: [], resById: () => undefined };
  const tables = [at(1600, 800), at(1900, 800)];
  const full = analyze(tables, env);
  const same = analyze(tables, env, true);
  assert.equal(passagesOf(full, null), full);
  assert.equal(passagesOf(same, full), full);
  assert.equal(passagesOf(same, null), same);
  const moved = analyze([at(1600, 800), at(1905, 800)], env, true);
  assert.equal(passagesOf(moved, full), moved);
  const fewer = analyze([tables[0]], env, true);
  assert.equal(passagesOf(fewer, full), fewer);
});

test('the mark of a problem takes a corner that no number touches', () => {
  // A table of two modules, seen at half a pixel for each centimeter.
  const modules = [
    [1000, 800],
    [1080, 800],
  ];
  const corner = (numbers, o) => {
    const { x, y, dx, dy } = markCorner(modules, numbers, 0.5, o);
    return [x, y, Math.sign(dx), Math.sign(dy)];
  };
  const on = (x, y) => ({ x1: x, y1: y, x2: x, y2: y, bad: true });
  assert.deepEqual(corner([]), [1000, 800, -1, -1]);
  assert.deepEqual(corner([on(990, 790)]), [1160, 800, 1, -1]);
  assert.deepEqual(corner([on(990, 790), on(1170, 790)]), [1000, 880, -1, 1]);
  assert.deepEqual(corner([on(990, 790), on(1170, 790), on(990, 890)]), [1160, 880, 1, 1]);
  // Nowhere free: the corner with the most air, here the one its number only nears.
  assert.deepEqual(corner([on(990, 790), on(1170, 790), on(990, 890), on(1200, 890)]), [1160, 880, 1, 1]);
  // The lock of a single module is in its top right corner.
  const single = markCorner([[1000, 800]], [on(990, 790)], 0.5, { locked: true });
  assert.deepEqual([single.x, single.y], [1000, 880]);
});

test('who waits for a table still taken leads to it without marking it', () => {
  const m = 'R5: Gallo attende, prenotazione 21:00';
  const list = problems({
    S: { tables: [{ p: 1 }], res: [], p: {} },
    A: { g: [{ id: 'R5' }], V: [[]], msgs: [m], waits: new Map([[m, 0]]) },
    unplaced: [],
    autoSplit: [],
  });
  assert.deepEqual(
    list.map((p) => [p.text, p.short, p.tables]),
    [[m, 'Gallo: tavolo non pronto', [0]]],
  );
  assert.deepEqual(tableProblems(list, 1), ['']);
});
