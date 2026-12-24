import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitGroup } from '../../src/engine/insert.js';
import { modulesOf } from '../../src/tables/shape.js';
import { makeEnv, table } from '../helpers.js';
import {
  inputFor,
  group,
  stocked,
  four,
  own,
  spot,
  NOWHERE,
  assertClean,
  fit,
  SEVENTEEN,
  planned,
  ROSSI,
} from './insert.kit.js';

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
  // Nothing on the earlier side: both are later, however far.
  assert.deepEqual(fitGroup(tables, group(2, 4, '19:40', { d: 60 }), early).times, ['21:10', '21:15']);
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

test('a free table is taken as it is', () => {
  const out = fit([four()], group(1, 4, '20:00'), inputFor([], stocked(2)));
  assert.deepEqual(out, [four({ p: 1 })]);
});

test('the guest of a fixed table does not become fixed, and the table stays fixed', () => {
  const input = inputFor([], stocked(2));
  const out = fit([four({ lock: true })], group(1, 4, '20:00'), input);
  assert.deepEqual(out, [four({ lock: true, e: 1200 }), four({ p: 1, s: 1200 })]);
  // Asked again it is where it was.
  assert.deepEqual(fit(out, group(1, 4, '20:00'), inputFor([group(1, 4, '20:00')], stocked(2))), out);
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
  // The only free time is more than two hours later.
  assert.deepEqual(fitGroup(tables, bianchi, inputFor(reservations, stocked(2))), {
    tables: null,
    times: ['21:50', '21:55'],
  });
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

// Two tables of one module near each other in the Saletta, where only joined they seat six.
const single = (x, fields) => table({ x, y: 150, ...fields });
const apart = () => [single(150, { p: 1 }), single(365, { p: 2 })];
const inSaletta = (id, p, t, d = 60) => group(id, p, t, { d, r: 'S' });
const SIX = inSaletta(3, 6, '21:00');
const fours = (second = 60) => [inSaletta(1, 4, '19:30'), inSaletta(2, 4, '19:30', second)];
/** An input with nothing in the rooms: the default zones are in the way here. */
const bare = (reservations, fields) => inputFor(reservations, { env: makeEnv({}, reservations), ...fields });
/** The result of adding `r`, verified against the whole evening. */
function joinedFit(tables, r, input) {
  const out = fitGroup(tables, r, input);
  assert.ok(out.tables, `no room, times ${out.times}`);
  const all = [...input.reservations.filter((x) => x.id !== r.id), r];
  assertClean(out.tables, all, { ...input, env: makeEnv({}, all) });
  return out.tables;
}

test('free tables are joined after the tables there and a new one, within the limit of moves', () => {
  const input = bare(fours(), stocked(2));
  const out = joinedFit(apart(), SIX, input);
  const [joinedUp] = own(out, 3);
  assert.deepEqual([spot(joinedUp), joinedUp.k, joinedUp.s], [[150, 150], 2, 1250]);
  // With modules to spare a new table comes first: those there are left as they are.
  const spare = joinedFit(apart(), SIX, bare(fours(), stocked(4)));
  assert.ok(apart().every((t, i) => JSON.stringify(spare[i]) === JSON.stringify(t)));
  assert.equal(fitGroup(apart(), SIX, { ...input, limits: { stock: 2, maxMoves: 0 } }).tables, null);
});

test('a table only the reservation had is not joined with the others', () => {
  const reservations = [...fours(), inSaletta(3, 4, '21:00')];
  const tables = [...apart(), single(580, { p: 3 })];
  const out = joinedFit(tables, SIX, bare(reservations, stocked(3)));
  assert.ok(out.every((t) => t.x !== 580));
});

test('what only joined tables can do is offered at the other times', () => {
  // The second table is free from 21:05.
  const input = bare(fours(75), stocked(2));
  const early = { ...SIX, t: '20:45' };
  assert.deepEqual(fitGroup(apart(), early, input), { tables: null, times: ['21:05', '21:10'] });
  assert.equal(own(joinedFit(apart(), { ...early, t: '21:05' }, input), 3).length, 1);
});

test('a fixed table is not joined, also when a guest is on it', () => {
  const [a, b] = apart();
  const held = [a, { ...b, p: null, lock: true, e: 1170 }, { ...b, s: 1170 }];
  assert.equal(fitGroup(held, SIX, bare(fours(), stocked(2))).tables, null);
});
