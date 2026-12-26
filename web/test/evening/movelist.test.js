import assert from 'node:assert/strict';
import { test } from 'node:test';
import { movesList } from '../../src/evening/movelist.js';
import { keyOf } from '../../src/ui/sections/evening/movesData.js';
import { table } from '../helpers.js';
import { booking } from './drawn.kit.js';
import { env, listOf, SIM, texts } from './moves.kit.js';

const at = (x, fields = {}) => table({ x, y: 200, ...fields });

test('a table brought to the end of another, as drawn', () => {
  const reservations = [booking(1, 'Rossi', '21:45', 90, 8)];
  const tables = [at(1040, { k: 2, e: 1300 }), at(1360, { e: 1300 }), at(1040, { k: 3, s: 1300, p: 1 })];
  const [entry, ...more] = listOf(tables, reservations, 1270);
  assert.deepEqual(more, []);
  assert.deepEqual(entry, {
    kind: 'join',
    at: 1300,
    title: 'Unisci R1 e R2 per Rossi',
    groups: [{ id: 1, name: 'Rossi', people: 8, arrival: 1305 }],
    tables: ['R1', 'R2'],
    moves: [{ n: 1, text: 'Porta il tavolo R2 in fondo a R1.', moves: [{ from: [1360, 200], to: [1200, 200] }] }],
    modules: 1,
    blocked: 0,
    occupied: [],
    records: [2],
    done: false,
    late: false,
    in: 30,
  });
});

test('done when Fatto is pressed, late when its minute is past', () => {
  const tables = [at(1100, { e: 1300 }), at(1300, { e: 1300 }), at(1100, { k: 2, s: 1300 })];
  const state = (now) => {
    const [{ done, late, in: within }] = listOf(tables, [], now);
    return [done, late, within];
  };
  assert.deepEqual(state(1300), [false, false, 0]);
  assert.deepEqual(state(1301), [false, true, null]);
  assert.deepEqual(state(null), [false, false, null]);
  tables[2].done = true;
  assert.deepEqual(state(1301), [true, false, null]);
});

test('the preparation of the room is one entry, done once service starts', () => {
  const tables = [at(1100, { e: 1140 }), at(1200, { s: 1140 }), at(1600, { e: 1150 }), at(1700, { s: 1150 })];
  const entry = {
    kind: 'setup',
    at: 1170,
    title: 'Sala preparata',
    detail: 'Prima dell’apertura, 19:30',
    groups: [],
    tables: [],
    moves: [],
    modules: 0,
    blocked: 0,
    occupied: [],
    records: [],
    done: true,
    late: false,
    in: null,
  };
  assert.deepEqual(listOf(tables, [], 1270), [entry]);
  assert.deepEqual(listOf(tables, [], 1100), [{ ...entry, title: 'Prepara la sala', done: false, in: 70 }]);
});

test('the preparation stands before the set-ups of service', () => {
  const tables = [at(1100, { e: 1300 }), at(1250, { s: 1300 })];
  assert.deepEqual(
    movesList(tables, [], env, SIM, { now: 1270 }).map((e) => e.kind),
    ['setup', 'place'],
  );
});

test('a room with nothing to move in service still has its preparation', () => {
  const tables = [at(1100, { e: 1300 }), at(1100, { s: 1300 })];
  assert.deepEqual(
    listOf(tables, [], 1270).map((e) => [e.kind, e.title]),
    [['setup', 'Sala preparata']],
  );
  assert.deepEqual(listOf([], [], 1270), []);
});

test('a split says whom the tables are for', () => {
  const reservations = [booking(1, 'Rossi', '21:45', 90, 4), booking(2, 'Bianchi', '21:50', 90, 4)];
  const tables = [at(1100, { k: 2, e: 1300 }), at(1100, { s: 1300, p: 1 }), at(1315, { s: 1300, p: 2 })];
  const [entry] = listOf(tables, reservations, 1270);
  assert.equal(entry.kind, 'split');
  assert.equal(entry.title, 'Separa R1 per Rossi e Bianchi');
  assert.deepEqual(entry.tables, ['R1', 'R2']);
  assert.deepEqual(texts(entry), ['Allontana un tavolo da R1: diventa R2.']);
});

test('a part of two tables that comes off takes its new name, then the rest joins it', () => {
  const tables = [at(1100, { k: 4, e: 1300 }), at(1100, { k: 2, s: 1300 }), at(1360, { k: 2, s: 1300 })];
  const [entry] = listOf(tables, [], 1270);
  assert.equal(entry.title, 'Separa R1');
  assert.deepEqual(texts(entry), ['Allontana 2 tavoli da R1: diventano R2.']);
  assert.deepEqual([entry.modules, entry.moves[0].moves.length], [2, 2]);
});

test('a whole table that goes elsewhere, or only shifts', () => {
  const reservations = [booking(1, 'Rossi', '21:45', 90, 4)];
  const moved = (from, to) => listOf([at(from, { e: 1300 }), at(to, { s: 1300, p: 1 })], reservations, 1270)[0];
  const far = moved(1100, 1250);
  assert.deepEqual([far.kind, far.title], ['place', 'Sposta R1 per Rossi']);
  assert.deepEqual(texts(far), ['Porta il tavolo R1 al suo nuovo posto.']);
  assert.deepEqual(texts(moved(1100, 1135)), ['Sposta di poco il tavolo R1.']);
  assert.deepEqual(texts(moved(1100, 1140)), ['Porta il tavolo R1 al suo nuovo posto.']);
});

test('a small shift that ends against a table says both', () => {
  const tables = [at(1100, { e: 1300 }), at(1215, { e: 1300 }), at(1100, { k: 2, s: 1300 })];
  assert.deepEqual(texts(listOf(tables, [], 1270)[0]), ['Sposta di poco il tavolo R2, accanto a R1.']);
});

test('beside a single table and in front of a line', () => {
  const beside = [at(1100, { e: 1300 }), at(1300, { e: 1300 }), at(1100, { k: 2, s: 1300 })];
  assert.deepEqual(texts(listOf(beside, [], 1270)[0]), ['Porta il tavolo R2 accanto a R1.']);
  const front = [
    at(1100, { k: 2, e: 1300 }),
    at(1300, { y: 320, e: 1300 }),
    at(1100, { sh: 'L', k: 2, a: 1, s: 1300 }),
  ];
  assert.deepEqual(texts(listOf(front, [], 1270)[0]), ['Porta il tavolo R2 davanti a R1.']);
});

test('two tables that both move: the first goes to the new place, the other to it', () => {
  const tables = [at(1100, { e: 1300 }), at(1400, { e: 1300 }), at(1200, { k: 2, s: 1300 })];
  const [entry] = listOf(tables, [], 1270);
  assert.equal(entry.kind, 'join');
  assert.deepEqual(texts(entry), ['Porta il tavolo R1 al suo nuovo posto.', 'Porta il tavolo R2 accanto a R1.']);
  assert.deepEqual(
    entry.moves.map((m) => m.n),
    [1, 2],
  );
});

test('a table that passes from one to another keeps both', () => {
  const reservations = [booking(1, 'Rossi', '21:45', 90, 8)];
  const tables = [
    at(1100, { k: 2, e: 1300 }),
    at(1460, { k: 2, e: 1300 }),
    at(1100, { k: 3, s: 1300, p: 1 }),
    at(1540, { s: 1300 }),
  ];
  const [entry] = listOf(tables, reservations, 1270);
  assert.deepEqual([entry.kind, entry.title], ['move', 'Sposta R2 per Rossi']);
  assert.deepEqual(texts(entry), ['Porta un tavolo di R2 in fondo a R1.']);
});

test('two set-ups of one minute are two entries, in the order of their groups', () => {
  const reservations = [booking(1, 'Verdi', '21:50', 90, 4), booking(2, 'Rossi', '21:45', 90, 4)];
  const tables = [
    at(1100, { e: 1300 }),
    at(1250, { s: 1300, p: 1 }),
    at(1700, { e: 1300 }),
    at(1850, { s: 1300, p: 2 }),
  ];
  assert.deepEqual(
    listOf(tables, reservations, 1270).map((e) => e.title),
    ['Sposta R2 per Rossi', 'Sposta R1 per Verdi'],
  );
});

test('a free table that makes room is for the group that starts then', () => {
  const reservations = [booking(1, 'Rossi', '21:40', 90, 4)];
  const tables = [at(1100, { e: 1300 }), at(1250, { s: 1300 }), at(1700, { s: 1300, p: 1 })];
  assert.equal(listOf(tables, reservations, 1270)[0].title, 'Sposta R1 per Rossi');
});

test('the moves of a check already made are used, and the input stays as it was', () => {
  const tables = [at(1100, { e: 1300 }), at(1250, { s: 1300 })];
  const copy = structuredClone(tables);
  // Told that nothing moves, it counts the module that cannot be accounted for.
  assert.deepEqual(movesList(tables, [], env, SIM, { now: 1270, moves: [] })[1].blocked, 1);
  assert.equal(movesList(tables, [], env, SIM, { now: 1270 }).length, 2);
  assert.deepEqual(tables, copy);
});

test('a split names the table taken apart, not the one that only receives from it', () => {
  const tables = [
    at(1100, { k: 3, e: 1300 }),
    at(1385, { e: 1300 }),
    at(1100, { s: 1300 }),
    at(1180, { s: 1300 }),
    at(1305, { k: 2, s: 1300 }),
  ];
  const [entry] = listOf(tables, [], 1270);
  assert.deepEqual([entry.kind, entry.title], ['split', 'Separa R1']);
  assert.deepEqual(texts(entry), ['Il tavolo rimasto a destra diventa R3.', 'Porta un tavolo di R1 accanto a R2.']);
});

test('within one table the sentence says where without its name', () => {
  const row = at(1100, { k: 3, e: 1300 });
  const reshaped = (shape, y = 200) => texts(listOf([row, at(1100, { ...shape, y, s: 1300 })], [], 1270)[0]);
  assert.deepEqual(reshaped({ sh: 'L', k: 2, a: 1 }), ['Porta un tavolo di R1 davanti agli altri.']);
  const pair = [at(1100, { k: 2, e: 1300 }), at(1100, { k: 2, rot: 1, s: 1300 })];
  assert.deepEqual(texts(listOf(pair, [], 1270)[0]), ['Porta un tavolo di R1 accanto all’altro.']);
});

test('a table that crosses into another room takes a name of that room', () => {
  const tables = [table({ x: 1680, y: 520, e: 1300 }), table({ x: 1680, y: 660, s: 1300 })];
  const [entry] = listOf(tables, [], 1270, { doors: true });
  assert.deepEqual(texts(entry), ['Porta il tavolo R1 al suo nuovo posto: diventa Q1.']);
});

// A table brought from storage with the evening begun: it stands all evening.
const fromStorage = (x, fields) => at(x, { brought: 1215, ...fields });

test('a table from storage is a row at the time its group needs it', () => {
  const reservations = [booking(1, 'Rossi', '21:00', 90, 4)];
  const tables = [fromStorage(1100, { p: 1 })];
  const entry = {
    kind: 'bring',
    key: 'bring:1:1215',
    at: 1260,
    title: 'Aggiungi R1 per Rossi',
    groups: [{ id: 1, name: 'Rossi', people: 4, arrival: 1260 }],
    tables: ['R1'],
    moves: [{ n: 1, text: 'Aggiungi 1 tavolo', moves: [] }],
    modules: 1,
    blocked: 0,
    occupied: [],
    records: [0],
    done: false,
    used: false,
    late: false,
    in: 30,
  };
  assert.deepEqual(listOf(tables, reservations, 1230), [entry]);
  assert.deepEqual(listOf([{ ...tables[0], carried: true }], reservations, 1270), [{ ...entry, done: true, in: null }]);
});

test('a table brought for a group already due is needed from then', () => {
  const reservations = [booking(1, 'Rossi', '19:30', 90, 4)];
  const [entry] = listOf([fromStorage(1100, { p: 1, k: 2 })], reservations, 1230);
  assert.deepEqual([entry.at, entry.late, entry.modules], [1215, true, 2]);
  assert.deepEqual(texts(entry), ['Aggiungi 2 tavoli']);
});

test('the tables from storage of one group are one row, but a done one stays apart', () => {
  const reservations = [booking(1, 'Rossi', '21:00', 90, 8, {})];
  const tables = [fromStorage(1100, { p: 1 }), fromStorage(1500, { p: 1 })];
  const rows = (list) => listOf(list, reservations, 1230).map((e) => [e.title, e.records, e.done]);
  assert.deepEqual(rows(tables), [['Aggiungi R1 e R2 per Rossi', [0, 1], false]]);
  assert.deepEqual(rows([{ ...tables[0], carried: true }, tables[1]]), [
    ['Aggiungi R1 per Rossi', [0], true],
    ['Aggiungi R2 per Rossi', [1], false],
  ]);
});

test('one table from storage used twice is one row, for its first group', () => {
  const reservations = [booking(1, 'Rossi', '20:30', 30, 4), booking(2, 'Bianchi', '21:30', 30, 4)];
  const tables = [fromStorage(1100, { p: 2, s: 1280 }), fromStorage(1100, { p: 1, e: 1280 })];
  const bring = listOf(tables, reservations, 1215).filter((e) => e.kind === 'bring');
  assert.deepEqual(
    bring.map((e) => [e.at, e.title, e.records]),
    [[1230, 'Aggiungi R1 per Rossi', [1]]],
  );
});

test('with more tables each step says which one', () => {
  const reservations = [booking(1, 'Rossi', '21:00', 90, 8)];
  const [entry] = listOf([fromStorage(1100, { p: 1, k: 2 }), fromStorage(1600, { p: 1 })], reservations, 1230);
  assert.deepEqual(texts(entry), ['R1: aggiungi 2 tavoli', 'R2: aggiungi 1 tavolo']);
  assert.equal(entry.modules, 3);
});

const brought = (list) => list.filter((e) => e.kind === 'bring').map((e) => [e.at, e.title, e.records, e.done]);

test('the row passes to the next group when the first one of a reused table has cancelled', () => {
  const reservations = [booking(2, 'Bianchi', '22:10', 60, 4)];
  const tables = [fromStorage(1100, { e: 1310 }), fromStorage(1100, { p: 2, s: 1310 })];
  assert.deepEqual(brought(listOf(tables, reservations, 1215)), [[1330, 'Aggiungi R1 per Bianchi', [0], false]]);
  const carried = [{ ...tables[0], carried: true }, tables[1]];
  assert.equal(brought(listOf(carried, reservations, 1215))[0][3], true);
});

test('a table not yet brought and then joined or divided keeps its row', () => {
  const reservations = [booking(1, 'Rossi', '21:00', 90, 5), booking(2, 'Bianchi', '21:15', 90, 2)];
  const joined = [fromStorage(1100, { e: 1225 }), at(1180, { e: 1225 }), at(1100, { k: 2, p: 1, s: 1225 })];
  assert.deepEqual(brought(listOf(joined, reservations, 1215)), [[1260, 'Aggiungi R1 per Rossi', [0], false]]);
  // Divided: the two parts go to two groups, the row is of the first to come.
  const divided = [fromStorage(1100, { k: 2, e: 1225 }), at(1100, { p: 2, s: 1225 }), at(1180, { p: 1, s: 1225 })];
  assert.deepEqual(brought(listOf(divided, reservations, 1215)), [[1260, 'Aggiungi R1 per Rossi', [0], false]]);
  // Moved away whole: found where it went.
  const slid = [fromStorage(1100, { e: 1225 }), at(1250, { p: 1, s: 1225 })];
  // "Sposta" carries it before its group comes: it is added by then.
  assert.deepEqual(brought(listOf(slid, reservations, 1215)), [[1225, 'Aggiungi R1 per Rossi', [0], false]]);
  // Dragged by hand, it is the same record somewhere else.
  const dragged = [fromStorage(1600, { p: 1 })];
  assert.deepEqual(brought(listOf(dragged, reservations, 1215)), [[1260, 'Aggiungi R1 per Rossi', [0], false]]);
});

test('the arrival changes the time of the row, not its key', () => {
  const tables = [fromStorage(1100, { p: 1 })];
  const row = (marks) => listOf(tables, [booking(1, 'Rossi', '21:00', 90, 4, marks)], 1241)[0];
  assert.deepEqual([row({}).at, row({ arr: 1240 }).at], [1260, 1240]);
  assert.equal(keyOf(row({ arr: 1240 })), keyOf(row({})));
});

test('a table joined with a move before it is carried: it is added then, and first', () => {
  const reservations = [booking(1, 'Rossi', '21:45', 90, 8)];
  const tables = [fromStorage(1360, { e: 1280 }), at(1040, { k: 2, e: 1280 }), at(1040, { k: 3, s: 1280, p: 1 })];
  assert.deepEqual(
    listOf(tables, reservations, 1215).map((e) => [e.kind, e.at, e.records]),
    [
      ['bring', 1280, [0]],
      ['join', 1280, [2]],
    ],
  );
});

test('the row passes to the next group when the first one is marked gone', () => {
  const rossi = booking(1, 'Rossi', '20:30', 60, 4, { left: 1240 });
  const tables = [fromStorage(1100, { p: 1, e: 1310 }), fromStorage(1100, { p: 2, s: 1310 })];
  const later = [rossi, booking(2, 'Bianchi', '22:10', 60, 4)];
  assert.deepEqual(brought(listOf(tables, later, 1245)), [[1330, 'Aggiungi R1 per Bianchi', [0], false]]);
  assert.deepEqual(brought(listOf([fromStorage(1100, { p: 1 })], [rossi], 1245)), []);
  // Carried already, it stays as it was done.
  const carried = [{ ...tables[0], carried: true }, tables[1]];
  assert.deepEqual(brought(listOf(carried, later, 1245)), [[1230, 'Aggiungi R1 per Rossi', [0], true]]);
});

test('the key of a row from storage follows its group, and no two rows share it', () => {
  const reservations = [booking(1, 'Rossi', '21:00', 90, 8), booking(2, 'Verdi', '22:00', 90, 4)];
  const keys = (tables) => listOf(tables, reservations, 1230).map(keyOf);
  const rossi = fromStorage(1100, { p: 1 });
  const verdi = fromStorage(1600, { p: 2, brought: 1220 });
  const [first, second] = keys([rossi, verdi]);
  assert.notEqual(first, second);
  // Another device took the first table away: the card of Rossi does not become that of Verdi.
  assert.deepEqual(keys([verdi]), [second]);
  assert.deepEqual(keys([{ ...rossi, carried: true }]), [first]);
  const both = keys([{ ...rossi, carried: true }, fromStorage(1600, { p: 1 })]);
  assert.equal(new Set(both).size, 2);
});

test('a table from storage used by a group arrived is in the room, without "Fatto"', () => {
  const tables = [fromStorage(1100, { p: 1, e: 1310 }), fromStorage(1100, { p: 2, s: 1310 })];
  const rows = (marks) => {
    const reservations = [booking(1, 'Rossi', '20:30', 60, 4, marks), booking(2, 'Bianchi', '22:10', 60, 4)];
    return listOf(tables, reservations, 1310)
      .filter((e) => e.kind === 'bring')
      .map((e) => [e.title, e.done, e.used, e.records]);
  };
  const waiting = [['Aggiungi R1 per Rossi', false, false, [0]]];
  assert.deepEqual(rows({}), waiting);
  // At the table, or gone after eating there.
  for (const marks of [{ arr: 1230 }, { arr: 1230, left: 1300 }]) {
    assert.deepEqual(rows(marks), [['Aggiungi R1 per Rossi', true, true, [0]]]);
  }
  // Arrived before the table was asked for: it says nothing about the table.
  assert.deepEqual(rows({ arr: 1210 }), waiting);
});

test('no row for a table of before the opening, nor for one no group uses', () => {
  const reservations = [booking(1, 'Rossi', '21:00', 90, 4)];
  for (const tables of [[at(1100, { p: 1 })], [fromStorage(1100)]]) {
    assert.deepEqual(
      listOf(tables, reservations, 1230).map((e) => e.kind),
      ['setup'],
    );
  }
});
