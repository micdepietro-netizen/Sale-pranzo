// Over whole evenings made by the engine, the counts agree with the reservations.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { seatedByRoom } from '../../src/evening/states.js';
import { interval } from '../../src/evening/timeline.js';
import { madeEvenings, SIM } from './made.kit.js';

for (const [name, { reservations, tables, env }] of madeEvenings()) {
  test(`${name}: people seated are those of the groups then at a table`, () => {
    const placed = reservations.filter((r) => tables.some((t) => t.p === r.id));
    for (let at = 1170; at <= 1500; at += 5) {
      const due = placed.filter((r) => interval(r, SIM).from <= at && at < interval(r, SIM).to);
      const rooms = seatedByRoom(tables, reservations, env, SIM, { at, now: null });
      assert.equal(
        rooms.reduce((sum, r) => sum + r.seated, 0),
        due.reduce((sum, r) => sum + r.p, 0),
        `at ${at}`,
      );
    }
  });
}
