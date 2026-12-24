import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eveningOf } from '../../src/evening/evening.js';
import { geometry } from '../../src/tables/geom.js';
import { moveShapes, labelBox } from '../../src/ui/sections/evening/moveShapes.js';
import { realData, realHalfHours, realNumbers } from '../../src/ui/sections/evening/real.js';
import { moving } from '../../tests/e2e/serata.kit.mjs';
import { makeEnv } from '../helpers.js';

const SIM = { open: '19:30', last: '22:30', close: '23:30', reset: 20 };

function read(state, now = 1270) {
  const env = makeEnv({}, state.res);
  const evening = eveningOf(state.tables, state.res, env, state.sim);
  const g = geometry(state.tables, env);
  return { evening, g, data: realData(state, g, evening, { now }) };
}

test('the people and the bars follow the plan, not a queue', () => {
  const state = moving({ sim: SIM });
  const { data, g } = read(state);
  assert.equal(data.from, 1170);
  assert.equal(data.seated[1270 - data.from], 4);
  // Colombo has not left: Rossi's table cannot be made yet.
  assert.equal(data.seated[1320 - data.from], 4);
  state.res[2] = { ...state.res[2], left: 1260 };
  assert.equal(read(state).data.seated[1320 - data.from], 8);
  delete state.res[2].left;
  const bars = data.rows.flatMap((row) => row.bars.map((b) => [b.name, b.from, b.to]));
  assert.deepEqual(bars.sort(), [
    ['Colombo', 1185, 1270],
    ['Marchetti', 1350, 1440],
    ['Rossi', 1305, 1395],
  ]);
  assert.equal(realHalfHours(data, state, g)[0].waiting, undefined);
});

test('the groups without a table are named, one gone without sitting is not', () => {
  const state = moving({ sim: SIM });
  state.res.push({ id: 4, n: 'Verdi', t: '20:00', d: 90, p: 2 }, { id: 5, n: 'Neri', t: '20:00', p: 2, left: 1200 });
  const { data, g } = read(state);
  const lines = Object.fromEntries(realNumbers(data, state, g).map((l) => [l.label, l]));
  assert.equal(lines['Gruppi con un tavolo'].value, '3 su 5');
  assert.equal(lines['Senza tavolo'].value, '2 persone');
  assert.equal(lines['Senza tavolo'].note, 'Verdi alle 20:00');
});

test('a move has one way for each table, none under half a module', () => {
  const state = moving({ sim: SIM });
  const entry = {
    at: 1300,
    records: [2],
    moves: [
      { n: 1, moves: [{ from: [1400, 200], to: [1260, 200] }] },
      { n: 2, moves: [{ from: [1100, 200], to: [1130, 200] }] },
    ],
  };
  const { made, carried, box } = moveShapes(entry, state.tables, () => 'R2');
  assert.deepEqual(made, [state.tables[2]]);
  assert.deepEqual(
    carried.map((c) => [c.n, c.name, c.arrow]),
    [
      [1, 'R2', true],
      [2, 'R2', false],
    ],
  );
  assert.deepEqual(box, [1100, 200, 380, 80]);
  assert.deepEqual(
    labelBox(
      [
        [1100, 200],
        [1180, 200],
      ],
      [{ to: [1180, 200] }],
    ),
    [1100, 200, 80, 80],
  );
});

test('bug 45: a late group is still there on its bar', () => {
  const state = moving({ sim: SIM });
  const colombo = (now) =>
    read(state, now)
      .data.rows.flatMap((r) => r.bars)
      .find((b) => b.name === 'Colombo');
  assert.equal(colombo(1270).here, true);
  // Still on time, gone, or on another day: the times alone say it.
  assert.equal(colombo(1200).here, false);
  assert.equal(colombo(null).here, false);
});
