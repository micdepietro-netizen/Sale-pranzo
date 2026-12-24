// The one minute of the evening that Pianta and Serata show.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initialState } from '../../src/state/defaults.js';
import { ctx, env, rebuildFloor, refresh } from '../../src/ui/context.js';
import { press } from '../../src/ui/plan/pointer.js';
import { choose, eveningNow, isTimed, pickedMinute, presentMinute, shownMinute } from '../../src/ui/moment.js';

const at = (date, hours, minutes) => new Date(date.getFullYear(), date.getMonth(), date.getDate(), hours, minutes);
const TODAY = new Date();
const iso = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
const table = (more) => ({ x: 1600, y: 800, sh: 'I', k: 1, a: 0, rot: 0, mir: 0, h: [1, 1], in: 1, p: null, ...more });

function start(more = {}) {
  const S = { ...initialState(), tables: [], res: [] };
  ctx.S = { ...S, ...more, sim: { ...S.sim, ...more.sim } };
  rebuildFloor();
  refresh();
  return ctx.S;
}

test('an evening is timed with a date, a table with times or a mark, not before', () => {
  assert.equal(isTimed(start({ tables: [table()], res: [{ id: 1, t: '20:00', p: 2 }] })), false);
  assert.equal(isTimed(start({ sim: { date: '2026-12-31' } })), true);
  assert.equal(isTimed(start({ tables: [table({ s: 1200 })] })), true);
  assert.equal(isTimed(start({ tables: [table({ e: 1200 })] })), true);
  assert.equal(isTimed(start({ res: [{ id: 1, arr: 1200 }] })), true);
  assert.equal(isTimed(start({ res: [{ id: 1, left: 1200 }] })), true);
});

test('there is a present minute only on the day of the evening', () => {
  start({ sim: { date: iso(TODAY), open: '00:00' } });
  assert.equal(presentMinute(at(TODAY, 21, 10)), 21 * 60 + 10);
  start({ sim: { date: '2001-01-01' } });
  assert.equal(presentMinute(), null);
  start();
  assert.equal(presentMinute(), null);
});

test('the minute shown is the chosen one, else the present, else the opening', () => {
  start({ sim: { date: '2001-01-01', open: '19:30' } });
  assert.equal(shownMinute(), 1170);
  choose(1295);
  assert.equal(pickedMinute(), 1295);
  assert.equal(shownMinute(), 1295);
});

test('choosing the present minute follows the present again', () => {
  const now = new Date();
  start({ sim: { date: iso(now), open: '00:00' } });
  choose(presentMinute() + 5);
  assert.notEqual(pickedMinute(), null);
  choose(presentMinute());
  assert.equal(pickedMinute(), null);
});

test('another evening forgets the chosen minute', () => {
  const S = start({ sim: { date: '2001-01-01' } });
  choose(1300);
  S.name = 'Capodanno';
  assert.equal(pickedMinute(), null);
  S.sim.date = '2001-01-02';
  choose(1300);
  S.sim.date = '2001-01-03';
  assert.equal(pickedMinute(), null);
});

test('what is shared about the evening is built once for each change', () => {
  start({ tables: [table()] });
  const first = eveningNow();
  assert.equal(eveningNow(), first);
  refresh(true);
  assert.notEqual(eveningNow(), first);
  assert.equal(eveningNow().tables, ctx.S.tables);
  assert.ok(env());
});

test('a table used twice has its name of the evening, not its place in the list', () => {
  start({ tables: [table({ e: 1200 }), table({ s: 1200 })] });
  assert.deepEqual(
    ctx.A.g.map((g) => g.id),
    ['Q1', 'Q1'],
  );
});

test('the minute shown does not move under a dragged table', () => {
  start({ sim: { date: '2001-01-01', open: '19:30' } });
  choose(1300);
  press.value = 'drag';
  choose(1400);
  assert.equal(shownMinute(), 1300);
  press.value = null;
  assert.equal(shownMinute(), 1400);
});
