import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitLabel, fitSingle, momentText, tableText } from '../../src/ui/plan/labels.js';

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
  assert.equal(long.name, 30);
  assert.equal(long.second, 72 / even('100/100'));
  const fixed = fitSingle({ id: 'R12', count: '4', locked: true }, even);
  assert.deepEqual([fixed.name, fixed.second], [48 / even('R12'), 33]);
});

test('one seat is said in the singular', () => {
  assert.equal(text({ p: null }, 1).count, '1 posto');
  const free = momentText({ id: 'Q2', m: [[0, 0]], n: 1 }, { state: 'free' });
  assert.equal(free.say, 'Q2, 1 posto, libero');
});
