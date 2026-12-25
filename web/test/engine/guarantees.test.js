// What must never break when planning again.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fit, fitGroup } from '../../src/engine/insert.js';
import { redoEvening, updateEvening } from '../../src/engine/keep.js';
import { seeded } from '../../src/reservations/generate.js';
import { groupOf } from '../../src/engine/chains.js';
import { differs } from '../../src/engine/other.js';
import { CHANGES, PAIR_CHANGES } from '../../src/engine/swap.js';
import { ROOMS } from '../../src/plan/rooms.js';
import { wallCheck } from '../../src/engine/wall.js';
import { makeEnv, table } from '../helpers.js';
import { SIM, group, inputFor, own, spot } from './insert.kit.js';

const all = (run) => {
  const seen = [];
  let pauses = 0;
  for (let step = run.next(); ; step = run.next()) {
    if (step.done) return { seen, out: step.value, pauses };
    if (step.value) seen.push(step.value);
    else pauses++;
  }
};

test('updating never displaces a group at its table', () => {
  const reservations = [group(1, 2, '20:30', { arr: 1225 }), group(2, 4, '20:30', { cap: 'no' })];
  const tables = [table({ x: 1600, y: 800, k: 2, h: [0, 0], p: 1 }), table({ x: 1900, y: 800, h: [0, 0] })];
  const input = inputFor(reservations, { tables, limits: { stock: 3, maxMoves: 0 }, now: 1226 });
  const { out } = all(updateEvening(input));
  assert.deepEqual(own(out.tables, 1).map(spot), [[1600, 800]]);
  assert.equal(out.proposal, null);
});

test('starting again never takes the table of a group for a larger one', () => {
  // One module in all: a plan from nothing would give it to the four.
  const reservations = [group(1, 2, '20:30'), group(2, 4, '20:30')];
  const tables = [table({ x: 1600, y: 800, p: 1 })];
  const input = inputFor(reservations, { tables, limits: { stock: 1, maxMoves: 4 }, work: 100000 });
  for (const plan of all(redoEvening(input)).seen) assert.ok(own(plan.tables, 1).length, 'group 1 lost its table');
});

test('starting again keeps the present plan when the other one is not better', () => {
  // One module each, full: nothing beats these places, and the planner would choose others.
  const reservations = [group(1, 4, '20:30'), group(2, 4, '20:30')];
  const tables = [table({ x: 1650, y: 900, p: 1 }), table({ x: 1950, y: 1100, p: 2 })];
  const input = inputFor(reservations, { tables, work: 100000 });
  const { seen, out } = all(redoEvening(input));
  assert.equal(seen.length, 1);
  assert.equal(out.people, 8);
  assert.deepEqual(out.tables, tables);
});

test('the search for a change stops at its ceiling', () => {
  // Six couples with the six modules there are, and four groups of eight out.
  const couples = [1, 2, 3, 4, 5, 6].map((id) => group(id, 2, '20:30'));
  const out4 = [7, 8, 9, 10].map((id) => group(id, 8, '20:30'));
  const tables = couples.map((g, i) => table({ x: 1520 + 150 * (i % 3), y: 800 + 250 * Math.floor(i / 3), p: g.id }));
  const input = inputFor([...couples, ...out4], { tables, limits: { stock: 6, maxMoves: 4 }, fromNothing: false });
  const { pauses, out } = all(updateEvening(input));
  assert.equal(out.proposal, null);
  // Two ways of entering for each group out, then the changes.
  assert.ok(pauses <= 2 * out4.length + CHANGES + PAIR_CHANGES, `${pauses} pauses`);
});

const zoned = (band, reservations) =>
  makeEnv(
    {
      zones: ROOMS.flatMap((R, i) =>
        i === 2
          ? [
              [R.x, R.y, R.w, band[0]],
              [R.x, R.y + band[1], R.w, R.h - band[1]],
            ].filter(([, , , h]) => h > 0)
          : [[R.x, R.y, R.w, R.h]],
      ),
    },
    reservations,
  );

// Two modules in line without heads: two chairs on each long side.
const bare = (y) => table({ x: 1660, y, k: 2, h: [0, 0] });
const atWall = (p, env) => wallCheck(groupOf(group(1, p, '20:30'), SIM), env, new Set());

test('a table against the wall has seats enough for the group', () => {
  const env = makeEnv({ zones: [] });
  assert.equal(atWall(2, env)(bare(650), { n: 0 }), true);
  assert.equal(atWall(3, env)(bare(650), { n: 0 }), false);
});

test('a table is against the wall only when its bare side touches it', () => {
  const env = makeEnv({ zones: [[1457, 990, 886, 100]] });
  // The chairs below are taken by a zone, but no wall is there.
  assert.equal(atWall(2, env)(bare(900), { n: 0 }), false);
});

test('no time already past is offered', () => {
  const reservations = [group(1, 4, '21:00')];
  const asked = group(2, 4, '20:30', { d: 60 });
  const tables = [table({ x: 1600, y: 800, k: 2, h: [0, 0], p: 1 })];
  const input = inputFor([...reservations, asked], { tables, limits: { stock: 2, maxMoves: 4 } });
  assert.deepEqual(fitGroup(tables, asked, input).times, ['19:40', '23:20']);
  // At 19:50 the earlier one is past: what is left is after the other group.
  assert.deepEqual(fitGroup(tables, asked, { ...input, now: 1190 }).times, ['23:20']);
});

test('plans differ when others are left out or a quarter of the groups sit elsewhere', () => {
  const reservations = [1, 2, 3, 4, 5, 6, 7, 8].map((id) => group(id, 2, '20:30'));
  const plan = (moved, missing = []) => ({
    tables: reservations.map((r, i) => table({ x: 1500 + 90 * i, y: i < moved ? 1000 : 800, p: r.id })),
    missing,
  });
  assert.equal(differs(plan(0), plan(0), reservations), false);
  assert.equal(differs(plan(0), plan(1), reservations), false);
  assert.equal(differs(plan(0), plan(2), reservations), true);
  assert.equal(differs(plan(0), plan(0, [{ id: 8, why: 'room' }]), reservations), true);
});

test('one question checks a bounded number of lists, the wall included', () => {
  const asked = group(1, 4, '20:30');
  const input = inputFor([asked], { env: zoned([0, 160], [asked]) });
  const answer = fit([], asked, input, { times: false });
  assert.equal(answer.wall, true);
  assert.ok(answer.checks >= 1 && answer.checks <= 30);
  // With no check left the wall is not tried either.
  assert.equal(fit([], asked, input, { times: false, checks: 0 }).tables, null);
});

test('starting again drops nobody whom the planner cannot seat', () => {
  // Only the Quadrata is free. The couple wants the Saletta, where its table was put by hand.
  const reservations = [group(1, 2, '20:30', { r: 'S' }), group(2, 4, '23:30', { d: 60, r: 'Q' })];
  const env = makeEnv({ zones: ROOMS.filter((_, i) => i !== 2).map((R) => [R.x, R.y, R.w, R.h]) }, reservations);
  const tables = [table({ x: ROOMS[0].x + 300, y: ROOMS[0].y + 150, p: 1 })];
  const input = inputFor(reservations, { env, tables, limits: { stock: 1, maxMoves: 4 }, work: 100000 });
  for (const plan of all(redoEvening(input)).seen) assert.ok(own(plan.tables, 1).length, 'group 1 lost its table');
});

test('starting again keeps the table of a group it cannot read', () => {
  for (const fields of [{ t: '' }, { p: 0 }]) {
    for (const now of [null, 1100, 1200]) {
      const reservations = [group(1, 2, '20:30', fields), group(2, 4, '20:30'), group(3, 4, '20:30')];
      const tables = [table({ x: 1600, y: 800, p: 1 }), table({ x: 1900, y: 800, p: 2 })];
      const input = inputFor(reservations, { tables, limits: { stock: 2, maxMoves: 4 }, now, work: 100000 });
      for (const plan of all(redoEvening(input)).seen) {
        assert.ok(own(plan.tables, 1).length, `group 1 lost its table, ${JSON.stringify(fields)} at ${now}`);
      }
    }
  }
});

/** Tables given one at a time until few are left, then three groups more. */
function tightRedo(seed) {
  const rnd = seeded(seed);
  const limits = { stock: 4 + Math.floor(rnd() * 5), maxMoves: 4 };
  const reservations = [];
  let tables = [];
  const make = () => {
    const p = 2 + Math.floor(rnd() * 7);
    const t = ['19:30', '20:00', '20:30', '21:00', '21:30', '22:00'][Math.floor(rnd() * 6)];
    return group(reservations.length + 1, p, t, { d: 60 + 15 * Math.floor(rnd() * 4) });
  };
  for (let i = 0; i < 14; i++) {
    const r = make();
    const out = fitGroup(tables, r, inputFor([...reservations, r], { tables, limits }));
    if (!out.tables) continue;
    tables = out.tables;
    reservations.push(r);
  }
  for (let i = 0; i < 3; i++) reservations.push(make());
  return inputFor(reservations, { tables, limits, work: 200000 });
}

test('starting again seats more when the search knows who must keep a table', () => {
  assert.equal(all(redoEvening(tightRedo(44))).out.people, 29);
});

test('the work of the input bounds the search for a change', () => {
  const couples = [1, 2, 3, 4, 5, 6].map((id) => group(id, 2, '20:30'));
  const out4 = [7, 8, 9, 10].map((id) => group(id, 8, '20:30'));
  const tables = couples.map((g, i) => table({ x: 1520 + 150 * (i % 3), y: 800 + 250 * Math.floor(i / 3), p: g.id }));
  const fields = { tables, limits: { stock: 6, maxMoves: 4 }, work: 1, fromNothing: false };
  const input = inputFor([...couples, ...out4], fields);
  // Two ways of entering for each group out, then the one change that uses up the work.
  assert.ok(all(updateEvening(input)).pauses <= 2 * out4.length + 1);
});
