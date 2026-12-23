import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitGroup } from '../../src/engine/insert.js';
import { solve } from '../../src/engine/plan.js';
import { checkEvening } from '../../src/evening/check.js';
import { DEFAULT_ZONES, SAMPLE_PARTIES } from '../../src/state/defaults.js';
import { geometry } from '../../src/tables/geom.js';
import { modulesOf } from '../../src/tables/shape.js';
import { makeEnv, table } from '../helpers.js';

const SIM = { open: '19:30', reset: 20 };
const LIMITS = { stock: null, maxMoves: 4 };

function inputFor(reservations, fields) {
  return {
    reservations,
    tables: [],
    env: makeEnv({ zones: DEFAULT_ZONES }, reservations),
    sim: SIM,
    limits: LIMITS,
    work: 600000,
    seed: 1,
    ...fields,
  };
}

const group = (id, p, t, fields) => ({ id, n: `G${id}`, t, d: 120, p, r: '', sh: 'A', ...fields });
const stocked = (stock) => ({ limits: { stock, maxMoves: 4 } });
/** Two modules in line without heads, four seats, well inside the Quadrata. */
const four = (fields) => table({ x: 1600, y: 800, k: 2, h: [0, 0], ...fields });
const seatsOfGroup = (tables, id, env) =>
  geometry(tables, env).reduce((s, g, i) => s + (tables[i].p === id ? g.n : 0), 0);
const own = (tables, id) => tables.filter((t) => t.p === id);
const spot = (t) => [t.x, t.y];
const NOWHERE = { tables: null, times: [] };

function assertClean(tables, reservations, input) {
  assert.deepEqual(checkEvening(tables, reservations, input.env, SIM, input.limits).warnings, []);
}

/** The result of adding `r`, verified against the whole evening. */
function fit(tables, r, input) {
  const out = fitGroup(tables, r, input);
  assert.ok(out.tables, `no room, times ${out.times}`);
  assert.deepEqual(out.times, []);
  const all = [...input.reservations.filter((x) => x.id !== r.id), r];
  assertClean(out.tables, all, { ...input, env: makeEnv({ zones: DEFAULT_ZONES }, all) });
  assert.ok(seatsOfGroup(out.tables, r.id, input.env) >= r.p);
  return out.tables;
}

const SEVENTEEN = SAMPLE_PARTIES.map((p, i) => group(i + 1, p, '20:30'));
let plan = null;
/** The tables of the 17 groups, planned once. */
const planned = () => (plan ??= solve(inputFor(SEVENTEEN)).best.tables);

test('a couple late in the evening takes the free time of a table of the planned 17 groups', () => {
  const input = inputFor(SEVENTEEN);
  const tables = planned();
  const copy = structuredClone(tables);
  const out = fit(tables, group(18, 2, '23:15'), input);
  const changed = tables.filter((t) => !out.includes(t));
  assert.equal(changed.length, 1);
  // Only the free time after its group is given away: 20:30 + 120 + 20 minutes.
  const [before] = changed;
  const added = out.filter((t) => !tables.includes(t));
  assert.deepEqual(
    added.find((t) => t.p === before.p),
    { ...before, e: 1370 },
  );
  assert.equal(added.length, 2);
  const couple = added.find((t) => t.p === 18);
  assert.deepEqual([couple.s, couple.e, ...spot(couple)], [1370, undefined, ...spot(before)]);
  assert.deepEqual(tables, copy);
});

const ROSSI = group(1, 4, '19:30', { n: 'Rossi' });

function onlyTable() {
  const input = inputFor([ROSSI], stocked(1));
  return { input, tables: fit([], ROSSI, input) };
}

test('with the only table taken, the nearest times are offered', () => {
  const { input, tables } = onlyTable();
  const copy = structuredClone([tables, input.reservations]);
  const bianchi = group(2, 4, '21:30', { n: 'Bianchi' });
  assert.deepEqual(fitGroup(tables, bianchi, input), { tables: null, times: ['21:50', '21:55'] });
  const out = fit(tables, { ...bianchi, t: '21:50' }, input);
  assert.deepEqual(spot(own(out, 2)[0]), spot(tables[0]));
  assert.deepEqual([own(out, 1)[0].e, own(out, 2)[0].s], [1310, 1310]);
  assert.deepEqual([tables, input.reservations], copy);
});

test('times are offered on both sides, the later first, none before opening', () => {
  const tables = [four({ p: 1 })];
  const middle = inputFor([group(1, 4, '21:00', { d: 30 })], stocked(2));
  // Held 21:00 to 21:50; a meal of 30 minutes needs 50.
  assert.deepEqual(fitGroup(tables, group(2, 4, '21:00', { d: 30 }), middle).times, ['21:50', '20:10']);
  assert.deepEqual(fitGroup(tables, group(2, 4, '20:45', { d: 30 }), middle).times, ['20:10', '20:05']);
  const early = inputFor([group(1, 4, '20:20', { d: 30 })], stocked(2));
  assert.deepEqual(fitGroup(tables, group(2, 4, '20:00', { d: 30 }), early).times, ['19:30', '21:10']);
  // 21:10 is 90 minutes after 19:40; the next step would be too far.
  assert.deepEqual(fitGroup(tables, group(2, 4, '19:40', { d: 60 }), early).times, ['21:10']);
});

test('a gap between two groups is used, and the tables of others keep their groups', () => {
  const reservations = [group(1, 4, '19:30', { d: 60 }), group(2, 4, '23:00', { d: 60 })];
  const tables = [four({ p: 1, e: 1250 }), four({ p: 2, s: 1250 })];
  const out = fit(tables, group(3, 4, '21:00', { d: 60 }), inputFor(reservations, stocked(2)));
  assert.deepEqual(out, [tables[0], four({ p: 2, s: 1340 }), four({ p: 3, s: 1250, e: 1340 })]);
  assert.equal(out[0], tables[0]);
  // A record with no group in the gap keeps what the new group does not take.
  const held = [tables[0], four({ s: 1250, e: 1370 }), four({ p: 2, s: 1370 })];
  const after = fit(held, group(3, 4, '21:00', { d: 60 }), inputFor(reservations, stocked(2)));
  assert.deepEqual(after, [held[0], four({ s: 1340, e: 1370 }), held[2], four({ p: 3, s: 1250, e: 1340 })]);
});

test('a free table is taken as it is, fixed or not', () => {
  const free = [four({ lock: true })];
  const out = fit(free, group(1, 4, '20:00'), inputFor([], stocked(2)));
  assert.deepEqual(out, [four({ lock: true, p: 1 })]);
});

test('the table with fewest empty seats, then least waiting, is chosen', () => {
  const six = table({ x: 1900, y: 1200, k: 3, h: [0, 0] });
  const input = inputFor([group(1, 4, '19:30', { d: 60 })]);
  const tables = [six, four({ x: 1900 }), four({ y: 1200, p: 1 })];
  // The table of G1 has waited since 20:50, the free one the whole evening.
  const out = fit(tables, group(2, 4, '21:00'), input);
  assert.deepEqual(spot(own(out, 2)[0]), [1600, 1200]);
  assert.deepEqual(spot(own(fit(tables, group(2, 6, '21:00'), input), 2)[0]), [1900, 1200]);
});

test('a table of another room, shape or heads, or with too few chairs, is left alone', () => {
  const free = [four()];
  const input = inputFor([], stocked(20));
  for (const fields of [{ r: 'S' }, { sh: 'L' }, { cap: 'si' }, { p: 5 }, { p: 4, tv: 2 }]) {
    const r = group(1, fields.p ?? 2, '20:00', fields);
    const out = fit(free, r, input);
    assert.ok(out.includes(free[0]), JSON.stringify(fields));
    assert.ok(own(out, 1).every((t) => String(spot(t)) !== '1600,800'));
  }
  assert.equal(own(fit(free, group(1, 4, '20:00', { tv: 2 }), input), 1).length, 2);
  // A table against its end takes one of its chairs away.
  const crowded = [table({ x: 1600, y: 800, k: 2 }), table({ x: 1760, y: 800 })];
  const six = fitGroup(crowded, group(1, 6, '20:00'), inputFor([], stocked(3)));
  assert.equal(six.tables, null);
});

test('a new table respects the stock at the busiest moment', () => {
  const reservations = [ROSSI];
  const tables = [four({ p: 1 })];
  const bianchi = group(2, 4, '20:00');
  assert.deepEqual(fitGroup(tables, bianchi, inputFor(reservations, stocked(2))), NOWHERE);
  const out = fit(tables, bianchi, inputFor(reservations, stocked(3)));
  assert.equal(out[0], tables[0]);
  assert.equal(
    out.reduce((n, t) => n + modulesOf(t).length, 0),
    3,
  );
});

test('a group too large for one table gets several', () => {
  const out = fit([], group(1, 40, '20:00', { r: 'Q' }), inputFor([]));
  assert.ok(own(out, 1).length > 1);
});

test('a reservation being edited leaves its own table first', () => {
  const { input, tables } = onlyTable();
  // The same group, a little later: the table it had is its own again.
  const later = fit(tables, { ...ROSSI, t: '20:00' }, input);
  assert.deepEqual(later.map(spot), tables.map(spot));
  // A group grown past its table: that table goes back to the stock.
  const larger = fit(tables, { ...ROSSI, p: 6 }, { ...input, limits: { stock: 2, maxMoves: 4 } });
  assert.ok(larger.every((t) => t.p === 1));
});

test('a table two groups share stays when one of them is edited', () => {
  const reservations = [group(1, 4, '19:30', { d: 60 }), group(2, 4, '22:00', { d: 60 })];
  const tables = [four({ p: 1, e: 1250 }), four({ p: 2, s: 1250 })];
  const out = fit(tables, group(2, 8, '22:00', { d: 60 }), inputFor(reservations, stocked(8)));
  assert.ok(out.includes(tables[0]));
  assert.deepEqual(own(out, null), [four({ s: 1250 })]);
});

test('the answer is quick when it does not fit too', () => {
  const input = inputFor(SEVENTEEN, stocked(1));
  const tables = planned();
  const before = process.cpuUsage();
  // Every time up to 90 minutes away is tried.
  const out = fitGroup(tables, group(18, 4, '21:45'), input);
  const { user, system } = process.cpuUsage(before);
  assert.deepEqual(out.times, ['22:50', '22:55']);
  // 200 ms asked for; the margin is for coverage and a loaded machine.
  assert.ok(user + system < 600000, `${(user + system) / 1000} ms`);
});

test('a reservation without a time or people gets no table and no times', () => {
  for (const fields of [{ t: '' }, { p: 0 }, { p: -2 }]) {
    assert.deepEqual(fitGroup([four()], { ...group(1, 4, '20:00'), ...fields }, inputFor([])), NOWHERE);
  }
});

test('warnings already there do not refuse a result', () => {
  // Two tables too close to each other, set by hand.
  const tables = [four(), four({ x: 1780 })];
  const out = fitGroup(tables, group(1, 2, '20:00'), inputFor([]));
  assert.equal(out.tables.length, 2);
});

test('reshape comes after the tables there and a new one, and is judged like them', () => {
  const tables = [four({ p: 1 })];
  const calls = [];
  const reshape = (g, list, context) => {
    calls.push([g.id, g.from, list, context, context.env.resById(g.id).t, context.space]);
    return [...list, four({ x: 1900, y: 1200, p: g.id })];
  };
  fit(tables, group(2, 4, '20:00'), inputFor([ROSSI], { reshape, ...stocked(3) }));
  assert.equal(calls.length, 0);
  // A stock of 2 refuses a second table, the new one as well as the answer of reshape.
  assert.deepEqual(fitGroup(tables, group(2, 4, '20:00'), inputFor([ROSSI], { reshape, ...stocked(2) })), NOWHERE);
  const [id, from, list, context, t] = calls[0];
  assert.deepEqual([id, from, list], [2, 1200, tables]);
  assert.deepEqual(Object.keys(context), ['env', 'sim', 'limits', 'space', 'counter']);
  assert.equal(t, '20:00');
  // One Space serves every time tried.
  assert.ok(calls.length > 1 && calls.every((c) => c[5] === calls[0][5]));
});

test('what only reshape can do is found, now or at another time', () => {
  // Two single modules, four chairs each, instead of the two in line.
  const one = (fields) => table({ x: 1600, y: 800, ...fields });
  const reshape = (g) => (g.from < 1230 ? null : [one({ p: 1 }), one({ x: 1900, y: 1200, p: g.id })]);
  const input = inputFor([ROSSI], { reshape, ...stocked(2) });
  const tables = [four({ p: 1 })];
  assert.deepEqual(fitGroup(tables, group(2, 4, '20:20'), input), { tables: null, times: ['20:30', '20:35'] });
  assert.equal(own(fit(tables, group(2, 4, '20:30'), input), 2).length, 1);
});
