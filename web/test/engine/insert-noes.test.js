import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitGroup } from '../../src/engine/insert.js';
import { DEFAULT_ZONES } from '../../src/state/defaults.js';
import { makeEnv, table } from '../helpers.js';
import {
  inputFor,
  group,
  stocked,
  four,
  own,
  spot,
  NOWHERE,
  fit,
  SEVENTEEN,
  planned,
  sorted,
  comfortable,
  ROSSI,
} from './insert.kit.js';

test('a refused first place does not end the search', () => {
  // Every table of the Quadrata is held, and the first place found there is refused.
  const spots = [
    [1512, 755, 4, 0],
    [1922, 755, 3, 1],
    [1457, 970, 2, 0],
    [1787, 970, 1, 0],
    [2082, 970, 1, 1],
  ];
  const reservations = spots.map((_, i) => group(i + 1, 1, '20:30'));
  const tables = spots.map(([x, y, k, h], i) => table({ x, y, k, h: [h, h], p: i + 1 }));
  // reshape comes after the new tables with the aisles free: they must be enough.
  let reads = 0;
  const limits = {
    // Read once for the new tables and once by every check of the evening.
    get stock() {
      reads++;
      return null;
    },
    maxMoves: 4,
  };
  const input = comfortable(reservations, { limits, reshape: () => assert.fail('reshape called') });
  assert.ok(fitGroup(tables, group(6, 4, '20:30'), input).tables);
  assert.ok(reads <= 4, `${reads} reads`);
});

test('a place only another scan order gives is found', () => {
  const tables = [
    [1737, 245, 3, 1],
    [345, 160, 1, 0],
    [1662, 685, 2, 1],
    [1992, 280, 3, 0],
    [680, 85, 2, 1],
    [2012, 1025, 1, 0],
    [1207, 335, 2, 1],
    [1497, 165, 2, 1],
    [1717, 1270, 2, 1],
  ].map(([x, y, k, rot], i) => table({ x, y, k, rot, h: [0, 0], p: i + 1 }));
  tables.push(table({ x: 1832, y: 685, sh: 'L', k: 2, a: 1, rot: 2, mir: 1, h: [0, 0], p: 10 }));
  const reservations = tables.map((t) => group(t.p, 1, '20:30'));
  const input = comfortable(reservations, { reshape: () => assert.fail('reshape called') });
  assert.ok(fitGroup(tables, group(11, 6, '20:30', { r: 'R' }), input).tables);
});

test('the comfort setting puts tables without heads first and excludes none', () => {
  const headed = [table({ x: 1600, y: 800, k: 2 })];
  for (const p of [4, 6]) {
    const out = fitGroup(headed, group(1, p, '20:00'), comfortable([], stocked(2)));
    assert.deepEqual(out.tables, [{ ...headed[0], p: 1 }], `${p}`);
  }
  const both = [table({ x: 1600, y: 800 }), four({ y: 1200, k: 3 })];
  const chosen = (input) => spot(own(fitGroup(both, group(1, 4, '20:00'), input).tables, 1)[0]);
  assert.deepEqual(chosen(comfortable([], stocked(4))), [1600, 1200]);
  assert.deepEqual(chosen(inputFor([], stocked(4))), [1600, 800]);
});

test('between equal tables the position decides, not the order of the list', () => {
  const out = fitGroup([four({ y: 1200 }), four()], group(1, 4, '20:00'), inputFor([], stocked(4)));
  assert.deepEqual(spot(own(out.tables, 1)[0]), [1600, 800]);
});

test('a table of a joined room serves a requested room', () => {
  const free = [table({ x: 400, y: 200, k: 2, h: [0, 0] })];
  const asked = group(1, 4, '20:00', { r: 'R' });
  const env = makeEnv({ merge: true });
  assert.deepEqual(fitGroup(free, asked, inputFor([], { env, ...stocked(2) })).tables, [{ ...free[0], p: 1 }]);
  assert.equal(fitGroup(free, asked, inputFor([], { env: makeEnv(), ...stocked(2) })).tables, null);
});

test('a fixed table of the reservation is not returned to the stock', () => {
  const grown = { ...ROSSI, p: 6 };
  const input = inputFor([ROSSI], stocked(2));
  assert.equal(fitGroup([table({ x: 1600, y: 800, p: 1, lock: true })], grown, input).tables, null);
  assert.ok(fitGroup([table({ x: 1600, y: 800, p: 1 })], grown, input).tables);
});

test('two divided groups sharing two tables: one is moved on its own tables', () => {
  const two = { d: 60, tv: 2 };
  const reservations = [group(1, 8, '19:30', two), group(2, 8, '21:30', two)];
  const tables = [800, 1200].flatMap((y) => [four({ y, p: 1, e: 1250 }), four({ y, p: 2, s: 1250 })]);
  const out = fitGroup(tables, group(2, 8, '21:35', two), inputFor(reservations, stocked(4)));
  assert.ok(out.tables, `no room, times ${out.times}`);
  assert.deepEqual(sorted(out.tables), sorted(tables));
});

test('a reservation on fixed tables keeps them, however many, asked again', () => {
  const tables = [four({ p: 1, lock: true }), four({ y: 1200, p: 1, lock: true })];
  const reservations = [group(1, 8, '20:30', { tv: 2 })];
  for (const r of [reservations[0], group(1, 8, '20:40')]) {
    const out = fitGroup(tables, r, inputFor(reservations, stocked(4)));
    assert.deepEqual(out.tables && sorted(out.tables), sorted(tables), r.t);
  }
});

test('a group already seated keeps its table and is offered no other time', () => {
  const seated = group(1, 4, '20:00', { arr: 1200 });
  const tables = [table({ x: 1600, y: 800, k: 3, h: [0, 0], p: 1 }), four({ y: 1200 })];
  const input = inputFor([seated], stocked(5));
  assert.deepEqual(sorted(fitGroup(tables, seated, input).tables), sorted(tables));
  const grown = { ...seated, p: 40 };
  assert.deepEqual(fitGroup(tables, grown, input), NOWHERE);
  assert.deepEqual(fitGroup(tables, { ...grown, arr: undefined, left: 1250 }, input), NOWHERE);
  // Arrived or gone, one look at its own time and no other.
  for (const fields of [{ arr: 1200 }, { left: 1260 }]) {
    let looks = 0;
    const reshape = () => (looks++, null);
    const late = group(2, 4, '20:00', fields);
    assert.deepEqual(fitGroup([four({ p: 1 })], late, inputFor([ROSSI], { reshape, ...stocked(2) })), NOWHERE);
    assert.equal(looks, 1);
  }
});

test('reshape gets the list without the tables only the group had', () => {
  const seen = [];
  const reshape = (g, list) => (seen.push(list), null);
  const tables = [four({ p: 1 }), four({ y: 1200, p: 2 })];
  const reservations = [ROSSI, group(2, 4, '19:30')];
  fitGroup(tables, { ...ROSSI, p: 40 }, inputFor(reservations, { reshape, ...stocked(4) }));
  assert.deepEqual(seen[0], [tables[1]]);
});

test('a refusal costs a few checks of the evening at most', () => {
  let checks = 0;
  const limits = {
    // Read by every checkEvening.
    get stock() {
      checks++;
      return 1;
    },
    maxMoves: 4,
  };
  const out = fitGroup(planned(), group(18, 4, '21:45'), inputFor(SEVENTEEN, { limits }));
  assert.deepEqual(out.times, ['22:50', '22:55']);
  assert.ok(checks <= 10, `${checks} checks`);
});

test('before saying no, places in the reserved aisle are checked, one after the other', () => {
  // Two ranks of tables in the Rettangolare: what is left for a couple lies where the aisle was reserved.
  const spots = [1237, 1362, 1487, 1612, 1737, 1862, 1987, 2112, 2237].map((x) => [x, 150]);
  spots.push(...[1362, 1487, 1612, 1737, 1862, 1987, 2112, 2237].map((x) => [x, 365]), [1027, 390]);
  const reservations = spots.map((_, i) => group(i + 1, 1, '20:30'));
  const tables = spots.map(([x, y], i) => table({ x, y, h: [0, 0], p: i + 1 }));
  const out = fit(tables, group(19, 2, '20:30', { r: 'R' }), inputFor(reservations));
  assert.equal(out.length, 19);
});

test('the places taken from one end do not hide those taken from the other', () => {
  const spots = [1062, 1462, 1667, 1872, 2077].map((x) => [x, 150]);
  spots.push(...[1262, 1467, 1672, 1877, 2082].map((x, i) => [x, i ? 365 : 345]));
  const reservations = spots.map((_, i) => group(i + 1, 1, '20:30'));
  const tables = spots.map(([x, y], i) => table({ x, y, k: 2, h: [0, 0], p: i + 1 }));
  assert.equal(fit(tables, group(11, 2, '20:30', { r: 'R' }), inputFor(reservations)).length, 11);
});

test('a group that wants two tables is not given one without the aisle', () => {
  const spots = [1062, 1462, 1667, 1872, 2077].map((x) => [x, 150]);
  spots.push(...[1262, 1467, 1672, 1877, 2082].map((x, i) => [x, i ? 365 : 345]));
  const reservations = spots.map((_, i) => group(i + 1, 1, '20:30'));
  const tables = spots.map(([x, y], i) => table({ x, y, k: 2, h: [0, 0], p: i + 1 }));
  const two = group(11, 2, '20:30', { r: 'R', tv: 2 });
  assert.equal(fitGroup(tables, two, inputFor(reservations)).tables, null);
});

test('a place next to the one refused is not hidden by the chairs', () => {
  // [x, y, modules, turned, heads] in the Rettangolare.
  const spots = [
    [1237, 150, 3, 0, 0],
    [1567, 150, 1, 0, 1],
    [1737, 150, 3, 0, 0],
    [2022, 150, 3, 0, 0],
    [1407, 320, 2, 1, 0],
    [1622, 320, 3, 1, 0],
    [1792, 365, 3, 0, 0],
    [2077, 365, 3, 0, 0],
    [1027, 390, 1, 0, 0],
  ];
  const reservations = spots.map((_, i) => group(i + 1, 1, '20:30'));
  const tables = spots.map(([x, y, k, rot, h], i) => table({ x, y, k, rot, h: [h, h], p: i + 1 }));
  fit(tables, group(10, 3, '20:30', { r: 'R' }), inputFor(reservations));
});

/** Five straight tables that fill the Quadrata, the first place left there refused. */
function fullQuadrata() {
  const spots = [
    [1512, 755, 4, 0],
    [1922, 755, 3, 1],
    [1457, 970, 2, 0],
    [1787, 970, 1, 0],
    [2082, 970, 1, 1],
  ];
  return {
    reservations: spots.map((_, i) => group(i + 1, 1, '20:30')),
    tables: spots.map(([x, y, k, h], i) => table({ x, y, k, h: [h, h], p: i + 1 })),
  };
}

test('with all the rooms joined, each one is still looked into by itself', () => {
  const { reservations, tables } = fullQuadrata();
  const env = makeEnv({ zones: DEFAULT_ZONES, comfort: 'comodo', merge: true, doors: true }, reservations);
  const two = group(6, 6, '20:30', { tv: 2 });
  for (const r of ['S', '']) {
    assert.ok(fitGroup(tables, { ...two, r }, inputFor(reservations, { env })).tables, `room '${r}'`);
  }
});

test('a group edited to more tables than it has gets them, to fewer keeps them', () => {
  const one = group(1, 8, '20:30');
  const single = [table({ x: 1600, y: 800, k: 3, p: 1 })];
  const out = fitGroup(single, { ...one, tv: 2 }, inputFor([one], stocked(8))).tables;
  assert.equal(own(out, 1).length, 2);
  const two = [four({ p: 1 }), four({ y: 1200, p: 1 })];
  const kept = fitGroup(two, one, inputFor([{ ...one, tv: 2 }], stocked(8))).tables;
  assert.deepEqual(sorted(kept), sorted(two));
});

test('the checks that new tables cost a question have a ceiling', () => {
  // On an empty floor there are places everywhere and every one is refused: the
  // first read of the stock sizes the new tables, the later ones find none.
  const checksFor = (r) => {
    let reads = 0;
    const limits = {
      get stock() {
        return reads++ ? 0 : null;
      },
      maxMoves: 4,
    };
    assert.equal(fitGroup([], r, inputFor([], { limits })).tables, null);
    // Three reads for each refused list, two for the evening without the group.
    return (reads - 3) / 3;
  };
  // 8 with the aisles free and 12 without the reserved one.
  const couple = checksFor(group(1, 2, '20:30'));
  assert.ok(couple > 12 && couple <= 20, `${couple} checks`);
  // Two tables: only with the aisles free, and there are more than 8 ways.
  assert.equal(checksFor(group(1, 8, '20:30', { tv: 2 })), 8);
});
