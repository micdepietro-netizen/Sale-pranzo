import assert from 'node:assert/strict';
import { test } from 'node:test';
import { redoEvening, updateEvening } from '../../src/engine/keep.js';
import { DEFAULT_WORK, solve } from '../../src/engine/plan.js';
import { STARTS_WORK } from '../../src/engine/starts.js';
import { checkEvening } from '../../src/evening/check.js';
import { seeded } from '../../src/reservations/generate.js';
import { makeEnv } from '../helpers.js';
import { CLOSE, EIGHTEEN, TWENTY, WIDE, bookings, standing } from './starts.kit.js';

const SIM = { open: '19:30', reset: 20 };
const LIMITS = { stock: 81, maxMoves: 4 };
function inputOf(reservations, settings, fields) {
  return {
    reservations,
    tables: [],
    env: makeEnv({ zones: [[75, 75, 210, 440]], ...settings }, reservations),
    sim: SIM,
    limits: LIMITS,
    seed: 1,
    ...fields,
  };
}

const last = (run) => {
  const seen = [];
  for (let step = run.next(); ; step = run.next()) {
    if (step.value) seen.push(step.value);
    if (step.done) return { seen, out: step.value };
  }
};

const seated = (tables) => new Set(tables.map((t) => t.p).filter((p) => p != null)).size;
const warnings = (tables, input) => checkEvening(tables, input.reservations, input.env, SIM, LIMITS).warnings;
const places = (tables, id) => tables.filter((t) => t.p === id).map((t) => [t.x, t.y, t.k]);

test('when a group is left out the search tries other starts and seats everyone', () => {
  for (const [rows, free, settings] of [
    [EIGHTEEN, true, WIDE],
    [TWENTY, false, WIDE],
  ]) {
    const input = inputOf(bookings(rows, free), settings);
    const alone = solve({ ...input, starts: false }).best;
    assert.equal(alone.missing.length, 1);
    const { first, best } = solve(input);
    assert.deepEqual(best.missing, []);
    assert.equal(seated(best.tables), rows.length);
    assert.deepEqual(warnings(best.tables, input), []);
    assert.ok(first.missing.length > 0);
    assert.ok(best.work <= alone.work + STARTS_WORK);
    assert.deepEqual(solve(input).best, best);
  }
});

test('when everyone fits the other starts change nothing', () => {
  const input = inputOf(bookings(TWENTY, false), CLOSE);
  const { best } = solve(input);
  assert.deepEqual(best.missing, []);
  assert.deepEqual(best, solve({ ...input, starts: false }).best);
});

test('with tables on the plan the one left out is seated by proposing who changes table', () => {
  const input = inputOf(bookings(EIGHTEEN), WIDE, { tables: standing() });
  const before = structuredClone(input.tables);
  const without = last(updateEvening({ ...input, fromNothing: false })).out;
  assert.equal(without.missing.length, 1);
  assert.equal(without.proposal, null);

  const { seen, out } = last(updateEvening(input));
  assert.deepEqual(input.tables, before);
  // Nothing moves on the plan itself, also in the plans shown meanwhile.
  for (const plan of seen) {
    for (const id of before.map((t) => t.p)) assert.deepEqual(places(plan.tables, id), places(before, id));
  }
  assert.deepEqual(out.tables, without.tables);
  assert.deepEqual(out.proposal.missing, []);
  assert.equal(seated(out.proposal.tables), 18);
  assert.equal(out.redo, undefined);
  assert.deepEqual(warnings(out.proposal.tables, input), []);
  assert.ok(out.proposal.changes.length > 0);
  for (const { id, to } of out.proposal.changes) {
    assert.deepEqual(places(to, id), places(out.proposal.tables, id));
  }
  // One room at a time is enough here: starting from nothing would move nearly everybody.
  assert.ok(out.proposal.changes.length <= 4, `${out.proposal.changes.length} groups move`);
  assert.equal(last(redoEvening(input)).out.missing.length, 0);
});

test('nothing is proposed when starting from nothing seats nobody more', () => {
  const reservations = bookings(EIGHTEEN).concat({
    id: 19,
    n: 'G19',
    p: 60,
    t: '20:30',
    d: 120,
    r: '',
    cap: '',
    sh: 'A',
    tv: 1,
  });
  const all = last(updateEvening(inputOf(reservations.slice(0, 18), WIDE, { tables: standing() }))).out;
  const tables = all.proposal.tables;
  const { out } = last(updateEvening(inputOf(reservations, WIDE, { tables })));
  assert.deepEqual(
    out.missing.map((m) => m.id),
    [19],
  );
  assert.equal(out.proposal, null);
  assert.equal(out.redo, true);
});

/** One sitting with about as many people as the rooms hold, some wishing a room or heads. */
function crowded(seed) {
  const rnd = seeded(seed * 31337 + 7);
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const target = 140 + Math.floor(rnd() * 30);
  const reservations = [];
  for (let sum = 0; sum < target;) {
    const id = reservations.length + 1;
    const p = pick([2, 4, 4, 4, 5, 6, 6, 6, 7, 8, 9, 9, 10, 12, 20]);
    const t = pick(['19:30', '20:00', '20:30', '20:30', '20:30', '20:45', '21:00']);
    const r = rnd() < 0.5 ? pick(['Q', 'R', 'S']) : '';
    const sh = rnd() < 0.8 ? 'I' : 'A';
    const cap = rnd() < 0.55 ? 'si' : rnd() < 0.4 ? 'no' : '';
    reservations.push({ id, n: `G${id}`, p, t, d: 120, r, sh, cap });
    sum += p;
  }
  return reservations;
}

test('the wall never leaves the plan of other starts behind the one of the search alone', () => {
  // Here another start seats more than the search, and the wall then adds less to it.
  const input = inputOf(crowded(13), { doors: true, merge: false, rows: true });
  assert.ok(solve(input).best.people >= solve({ ...input, starts: false }).best.people);
});

test('the work stays within its limits when somebody stays out whatever is tried', () => {
  const late = { id: 19, n: 'G19', p: 60, t: '20:30', d: 120, r: '', cap: '', sh: 'A', tv: 1 };
  const input = inputOf(bookings(EIGHTEEN).concat(late), WIDE);
  const { first, best } = solve(input);
  assert.ok(best.missing.length > 0);
  // The first plan, the search, the starts, and the first plan of a last one.
  assert.ok(best.work <= first.work + DEFAULT_WORK + STARTS_WORK + 500000, `work ${best.work}`);
});

test('nothing is planned again when the tables of 80 x 80 are not enough for anybody more', () => {
  const reservations = [1, 2, 3].map((id) => ({ id, n: `G${id}`, p: 4, t: '20:30', d: 120, r: '', sh: 'A' }));
  // Two tables of 80 x 80 hold two groups of four and never a third one.
  const input = inputOf(reservations, {}, { limits: { stock: 2, maxMoves: 4 } });
  const tables = solve(input).best.tables;
  const steps = (fields) => {
    const run = updateEvening({ ...input, tables, work: 1, ...fields });
    let n = 0;
    let step = run.next();
    for (; !step.done; step = run.next()) n++;
    return { n, out: step.value };
  };
  const { n, out } = steps();
  assert.equal(out.missing.length, 1);
  assert.equal(out.proposal, null);
  assert.equal(n, steps({ fromNothing: false }).n);
});

test('a group grown beyond the seats of its table does not make the others give up', () => {
  const group = (id, p, r) => ({ id, n: `G${id}`, p, t: '20:30', d: 120, r, sh: 'A', cap: '' });
  const before = [1, 2, 3, 4, 5].map((id) => group(id, 4, 'S')).concat(group(50, 4, 'Q'));
  const { tables } = solve(inputOf(before, {}, { limits: { stock: 6, maxMoves: 4 } })).best;
  assert.equal(seated(tables), 6);
  // Twelve people at a table for four: they need it alone, not three of them.
  const now = before.map((r) => (r.id === 50 ? { ...r, p: 12 } : { ...r, r: '' })).concat(group(99, 6, 'S'));
  const input = inputOf(now, {}, { tables, limits: { stock: 9, maxMoves: 4 } });
  const { out } = last(updateEvening(input));
  assert.equal(seated((out.proposal ?? out).tables), 7);
});
