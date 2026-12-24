// Over whole evenings made by the engine the list holds the moves of the check.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkEvening } from '../../src/evening/check.js';
import { movesList } from '../../src/evening/movelist.js';
import { madeEvenings, SIM } from './made.kit.js';

const LIMITS = { stock: null, maxMoves: null };
const key = (at, m) => JSON.stringify([at, m.from, m.to]);

for (const [name, { reservations, tables, env }] of madeEvenings()) {
  test(`${name}: the moves listed are those of the check`, () => {
    const { moves } = checkEvening(tables, reservations, env, SIM, LIMITS);
    const list = movesList(tables, reservations, env, SIM, { now: null });
    const listed = list.flatMap((e) => e.moves.flatMap((s) => s.moves.map((m) => key(e.at, m))));
    assert.deepEqual(
      listed.sort(),
      moves
        .filter((m) => m.at >= 1170)
        .map((m) => key(m.at, m))
        .sort(),
    );
    assert.equal(list.filter((e) => e.kind === 'setup').length, 1);
    assert.ok(list.every((e, i) => !i || list[i - 1].at <= e.at));
    for (const e of list.filter((x) => x.kind !== 'setup')) {
      assert.ok(e.title && e.tables.length && e.moves.every((m) => m.text.endsWith('.') && !m.text.includes('?')));
    }
  });
}

test('the plans the engine works out in full do join and split during service', () => {
  for (const name of ['join 4 worked', 'tight 7 worked', 'tight 8 worked']) {
    const { reservations, tables, env } = madeEvenings().get(name);
    const list = movesList(tables, reservations, env, SIM, { now: null });
    assert.ok(
      list.some((e) => e.kind === 'split'),
      name,
    );
  }
});
