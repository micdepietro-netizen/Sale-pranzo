// Tables that slide at the same minute, and the order in which to carry them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tableNames } from '../../src/evening/names.js';
import { numbered } from '../../src/evening/sentences.js';
import { table } from '../helpers.js';
import { booking } from './drawn.kit.js';
import { env, listOf, texts } from './moves.kit.js';

const at = (x, fields = {}) => table({ x, y: 200, ...fields });
const shift = (from, to) => [...from.map((x) => at(x, { e: 1300 })), ...to.map((x) => at(x, { s: 1300 }))];
const froms = (entry) => entry.moves.flatMap((s) => s.moves.map((m) => m.from[0]));

test('tables that slide at the same minute do not swap names', () => {
  assert.deepEqual(tableNames(shift([1100, 1300], [1290, 1400]), env), ['R1', 'R2', 'R1', 'R2']);
  assert.deepEqual(tableNames(shift([1100, 1240, 1380], [1200, 1350, 1500]), env), [
    'R1',
    'R2',
    'R3',
    'R1',
    'R2',
    'R3',
  ]);
});

test('a fixed table keeps its name while the others slide', () => {
  const tables = [...shift([1100, 1300], [1290, 1400]), at(1700, { lock: true, p: 1 })];
  assert.deepEqual(tableNames(tables, env), ['R1', 'R2', 'R1', 'R2', 'R3']);
  assert.deepEqual(listOf(tables, [], 1270)[0].tables, ['R1', 'R2']);
});

test('a table goes first where no table still to be moved stands', () => {
  const [entry, ...more] = listOf(shift([1100, 1300], [1290, 1400]), [], 1270);
  assert.deepEqual(more, []);
  assert.deepEqual(froms(entry), [1300, 1100]);
  assert.deepEqual(texts(entry), ['Porta il tavolo R2 al suo nuovo posto.', 'Porta il tavolo R1 al suo nuovo posto.']);
});

const move = (fields) => ({ from: [0, 0], to: [400, 0], source: 'R1', dest: 'R2', placed: [], ...fields });
const say = (fields) => numbered([move(fields)])[0].text;

test('a table of one module is carried, not taken from itself', () => {
  assert.equal(say({ single: true, stays: true }), 'Porta il tavolo R1 al suo nuovo posto: diventa R2.');
  assert.equal(say({ single: false, stays: true }), 'Allontana un tavolo da R1: diventa R2.');
});

test('a small shift to a table with a new name says the name', () => {
  assert.equal(say({ single: true, to: [30, 0], fresh: true }), 'Sposta di poco il tavolo R1: diventa R2.');
});

test('equal moves are one sentence, in the plural', () => {
  const two = (fields, to = [400, 480]) => {
    // The moves to one table share the list of what already stands there.
    const shared = { from: [0, 0], single: false, placed: [], ...fields };
    return numbered(to.map((x, i) => move({ ...shared, from: [i * 80, 0], to: [x, 0] }))).map((s) => s.text);
  };
  const placed = [[320, 0]];
  assert.deepEqual(two({ placed }), ['Porta 2 tavoli di R1 accanto a R2.']);
  assert.deepEqual(two({ stays: true }), ['Allontana 2 tavoli da R1: diventano R2.']);
  assert.deepEqual(two({}), ['Porta 2 tavoli di R1 al loro nuovo posto: diventano R2.']);
  assert.deepEqual(two({ dest: 'R1' }), ['Porta 2 tavoli di R1 al loro nuovo posto.']);
  assert.deepEqual(two({ dest: 'R1', placed }), ['Porta 2 tavoli di R1 accanto agli altri.']);
  assert.deepEqual(two({ fresh: true }, [30, 110]), ['Sposta di poco 2 tavoli di R1: diventano R2.']);
});

test('two tables carried to the end of another', () => {
  const tables = [at(1100, { k: 2, e: 1300 }), at(1400, { k: 2, e: 1300 }), at(1100, { k: 4, s: 1300 })];
  assert.deepEqual(texts(listOf(tables, [], 1270)[0]), ['Porta 2 tavoli di R2 in fondo a R1.']);
});

test('a part that stays and changes name is said first', () => {
  const tables = [
    at(1100, { k: 3, e: 1300 }),
    at(1100, { s: 1300 }),
    at(1260, { s: 1300 }),
    at(1180, { y: 340, s: 1300 }),
  ];
  const [entry] = listOf(tables, [], 1270);
  assert.deepEqual(texts(entry), ['Il tavolo rimasto a destra diventa R2.', 'Allontana un tavolo da R1: diventa R3.']);
  assert.deepEqual(entry.moves[0].moves, []);
});

test('the title names those who receive a module', () => {
  const reservations = [booking(1, 'Rossi', '21:45', 90, 8), booking(2, 'Verdi', '23:00', 90, 2)];
  const tables = [
    at(1100, { k: 2, e: 1300 }),
    at(1460, { k: 2, e: 1300 }),
    at(1100, { k: 3, s: 1300, p: 1 }),
    at(1540, { s: 1300, p: 2 }),
  ];
  assert.equal(listOf(tables, reservations, 1270)[0].title, 'Sposta R2 per Rossi');
});

test('the modules that cannot get there are counted', () => {
  const [entry] = listOf(shift([1100], [1600]), [], 1270);
  assert.deepEqual([entry.blocked, entry.moves, entry.done, entry.title], [1, [], false, 'Sposta R1']);
});
