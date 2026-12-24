// The other times of a group with no table at its own: one before and one after,
// over the whole evening, beside the wall offer too, and none when there is none.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitGroup, otherTimes } from '../../src/engine/insert.js';
import { checkEvening } from '../../src/evening/check.js';
import { createPlanner } from '../../src/planner/client.js';
import { ROOMS } from '../../src/plan/rooms.js';
import { DEFAULT_SPACING } from '../../src/state/defaults.js';
import { makeEnv } from '../helpers.js';
import { SIM, four, group, inputFor, stocked } from './insert.kit.js';

const sim = { ...SIM, last: '22:30' };
const all = (search) => {
  let step = search.next();
  while (!step.done) step = search.next();
  return step.value;
};

/** One table, held from 19:30 to 22:20: free only more than 90 minutes after 20:00. */
const held = group(1, 4, '19:30', { d: 150 });
const asked = group(2, 4, '20:00', { d: 60 });
const full = () => inputFor([held], { sim, ...stocked(1) });
const tables = () => fitGroup([], held, full()).tables;

test('the free times are found however far from the asked one, and are accepted when asked', () => {
  const input = full();
  const taken = tables();
  const answer = fitGroup(taken, asked, input);
  // Within 90 minutes there is nothing: the only one is 140 minutes later.
  assert.deepEqual(answer, { tables: null, times: ['22:20'] });
  for (const t of answer.times) {
    const out = fitGroup(taken, { ...asked, t }, input);
    assert.ok(out.tables && !out.wall, t);
    const everybody = [held, { ...asked, t }];
    const env = makeEnv({ zones: input.env.zones }, everybody);
    assert.deepEqual(checkEvening(out.tables, everybody, env, sim, input.limits).warnings, []);
  }
});

test('one time before and one after are offered, in order of time', () => {
  // Held 21:00 to 22:20: an hour long meal needs 80 minutes before that.
  const later = group(1, 4, '21:00', { d: 60 });
  const input = inputFor([later], { sim, ...stocked(1) });
  const taken = fitGroup([], later, input).tables;
  const r = { ...asked, t: '21:00' };
  const { times } = fitGroup(taken, r, input);
  assert.deepEqual(times, ['19:40', '22:20']);
  for (const t of times) assert.ok(fitGroup(taken, { ...r, t }, input).tables, t);
});

test('with a table only against the wall, the times with one away from it are offered too', () => {
  // Only a band under the top wall of the Quadrata is free; the table there was put by hand.
  const zones = ROOMS.map((R, i) => (i === 2 ? [R.x, R.y + 160, R.w, R.h - 160] : [R.x, R.y, R.w, R.h]));
  const reservations = [held];
  const input = inputFor(reservations, { sim, ...stocked(4), env: makeEnv({ zones }, reservations) });
  const answer = fitGroup([four({ p: 1 })], asked, input);
  assert.equal(answer.wall, true);
  assert.deepEqual(answer.times, ['22:20']);
});

test('with no free time in the whole evening there is none, and the search says it looked everywhere', () => {
  const input = inputFor([held], { sim, ...stocked(0) });
  assert.deepEqual(fitGroup([], asked, input), { tables: null, times: [] });
  assert.deepEqual(all(otherTimes([], asked, input)), { times: [], complete: true });
  // A group that is here or gone has no other time.
  assert.equal(all(otherTimes([], { ...asked, arr: 1200 }, input)), null);
});

test('the client asks the other times apart, and drops them', async () => {
  const planner = createPlanner();
  const input = {
    reservations: [held],
    tables: tables(),
    reservation: asked,
    settings: { ...DEFAULT_SPACING },
    zones: [],
    sim: { ...sim, order: 'QRS' },
    limits: { stock: 1, maxMoves: 4 },
  };
  assert.deepEqual(await planner.fit(input), { tables: null, times: [], version: undefined });
  assert.deepEqual((await planner.times(input)).times, ['22:20']);
  const dropped = planner.times(input);
  planner.dropTimes();
  await assert.rejects(dropped, { name: 'AbortError' });
});
