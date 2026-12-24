import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze } from '../../src/checks/analyze.js';
import { bbox } from '../../src/core/geometry.js';
import { N, prefix, sumR } from '../../src/core/grid.js';
import { Space } from '../../src/engine/space.js';
import { reserveAisles } from '../../src/layout/aisles.js';
import { findPosition } from '../../src/layout/findpos.js';
import { rowsY } from '../../src/layout/rows.js';
import { orientations, tableSpecs } from '../../src/layout/specs.js';
import { zoneMask } from '../../src/plan/floor.js';
import { QUADRATA, RETTANGOLARE } from '../../src/plan/rooms.js';
import { DEFAULT_ZONES } from '../../src/state/defaults.js';
import { seeded } from '../../src/reservations/generate.js';
import { footprintGap } from '../../src/tables/geom.js';
import { roomOfTable } from '../../src/tables/place.js';
import { chairZones, modulesOf } from '../../src/tables/shape.js';
import { makeEnv, table } from '../helpers.js';

const LEAN = 4;

/** Blocked cells of each room, built as pack.js does. */
function blockedOf(env, lean = LEAN) {
  const reserved = reserveAisles(env, lean);
  const zones = zoneMask(env.zones);
  return env.floor.notRoom.map((notRoom) => {
    const m = new Uint8Array(N);
    for (let c = 0; c < N; c++) m[c] = notRoom[c] || reserved[c] || zones[c];
    return prefix(m);
  });
}

/** Modules and the chairs inside the room, with their bounding box. */
function footprint(t, env) {
  const r = roomOfTable(t, env.p.merge);
  const chairs = chairZones(t, env.p.chair).filter((z) => r >= 0 && !sumR(env.floor.notRoomP[r], z));
  const fp = [...modulesOf(t), ...chairs];
  return [fp, bbox(fp)];
}

/** What findPosition answers: rows first in the Quadrata, then the scan order. */
function reference(spec, r, env, blocked, tables, order) {
  const t = { ...spec, x: 0, y: 0 };
  const opts = { blocked: blocked[r], placed: tables.map((u) => footprint(u, env)) };
  if (r === QUADRATA && env.p.rows && spec.sh === 'I' && !spec.rot) {
    const f = findPosition(t, r, env, { ...opts, rows: rowsY(env.p) });
    if (f) return f[0];
  }
  // order: bit 0 from the end, bit 1 by columns (findPosition: 1 right, 2 bottom, 4 columns).
  const f = findPosition(t, r, env, { ...opts, order: (order & 1 ? 3 : 0) | (order & 2 ? 4 : 0) });
  return f && f[0];
}

const at = (t) => t && [t.x, t.y];

function randomSpec(rnd, env) {
  const specs = tableSpecs({ p: 2 + Math.floor(rnd() * 15) }, env.p);
  const sp = specs[Math.floor(rnd() * specs.length)];
  const turns = orientations(sp);
  const [rot, mir] = turns[Math.floor(rnd() * turns.length)];
  return { ...sp, rot, mir };
}

test('empty Quadrata: the same position as findPosition', () => {
  const env = makeEnv({ rows: false });
  const sp = { ...tableSpecs({ p: 4 }, env.p)[0], rot: 0, mir: 0 };
  const got = new Space(env, LEAN).find(sp, QUADRATA, 0, { n: 0 });
  assert.deepEqual(at(got), at(reference(sp, QUADRATA, env, blockedOf(env), [], 0)));
  assert.deepEqual(got, { ...sp, x: got.x, y: got.y });
  assert.notEqual(got.h, sp.h, 'the record does not share arrays with the spec');
});

test('rows: straight tables in the Quadrata try the rows first', () => {
  const env = makeEnv();
  const sp = { ...tableSpecs({ p: 4 }, env.p)[0], rot: 0, mir: 0 };
  const space = new Space(env, LEAN);
  for (const order of [0, 1, 2, 3]) {
    const got = space.find(sp, QUADRATA, order, { n: 0 });
    assert.ok(rowsY(env.p).includes(got.y), `order ${order}: y ${got.y}`);
    assert.deepEqual(at(got), at(reference(sp, QUADRATA, env, blockedOf(env), [], order)));
  }
});

test('200 random placements keep the gap and raise no warning', () => {
  const env = makeEnv();
  const rnd = seeded(1);
  const space = new Space(env, LEAN);
  const all = [];
  let placed = 0;
  for (let step = 0; step < 200; step++) {
    const sp = randomSpec(rnd, env);
    const got = space.find(sp, Math.floor(rnd() * 3), Math.floor(rnd() * 4), { n: 0 });
    if (!got) {
      if (all.length) space.remove(all.splice(Math.floor(rnd() * all.length), 1)[0]);
      continue;
    }
    for (const other of all) {
      assert.ok(footprintGap(footprint(got, env)[0], footprint(other, env)[0]) >= 45, `step ${step}`);
    }
    space.add(got);
    all.push(got);
    placed++;
    assert.deepEqual(analyze(all, env, true).V.flat(), [], `step ${step}`);
  }
  assert.ok(placed > 60, `only ${placed} placed`);
});

for (const [name, settings] of [
  ['default settings', {}],
  ['merged rooms, open doors, a free zone', { merge: true, doors: true, rows: false, zones: [[75, 75, 210, 440]] }],
  ['wider gap', { seat: 60, wallc: 0 }],
]) {
  test(`with tables placed, the same answer as findPosition: ${name}`, () => {
    const env = makeEnv(settings);
    const blocked = blockedOf(env);
    const rnd = seeded(2);
    const space = new Space(env, LEAN);
    const all = [];
    let found = 0;
    let none = 0;
    for (let step = 0; step < 90; step++) {
      const sp = randomSpec(rnd, env);
      const r = Math.floor(rnd() * 3);
      const order = step % 4;
      const got = space.find(sp, r, order, { n: 0 });
      assert.deepEqual(at(got), at(reference(sp, r, env, blocked, all, order)), `step ${step}`);
      if (got) {
        found++;
        space.add(got);
        all.push(got);
      } else {
        none++;
        if (all.length) space.remove(all.shift());
      }
    }
    assert.ok(found > 20 && none > 5, `found ${found}, none ${none}`);
  });
}

test('hand-placed tables off the grid are kept at distance exactly', () => {
  const env = makeEnv();
  const blocked = blockedOf(env);
  const space = new Space(env, LEAN);
  const fixed = [table({ x: 151, y: 153 }), table({ x: 1203, y: 201, k: 3 }), table({ x: 1741, y: 902 })];
  fixed.forEach((t) => space.add(t));
  const sp = { ...tableSpecs({ p: 6 }, env.p)[0], rot: 0, mir: 0 };
  for (let r = 0; r < 3; r++) {
    for (let order = 0; order < 4; order++) {
      assert.deepEqual(at(space.find(sp, r, order, { n: 0 })), at(reference(sp, r, env, blocked, fixed, order)));
    }
  }
});

test('a chair that does not fit a fixed table does not take room', () => {
  const env = makeEnv({ rows: false });
  const space = new Space(env, LEAN);
  // Under the wall between Rettangolare and Quadrata: the chair below crosses out of the room.
  const against = table({ x: 1607, y: 555 });
  space.add(against);
  const sp = { ...table({}), rot: 0, mir: 0 };
  const got = space.find(sp, QUADRATA, 0, { n: 0 });
  assert.deepEqual(at(got), at(reference(sp, QUADRATA, env, blockedOf(env), [against], 0)));
  assert.deepEqual(at(got), [1732, 695]);
});

test('merged rooms: a fixed table in the opening keeps its chairs', () => {
  const env = makeEnv({ merge: true });
  const space = new Space(env, LEAN);
  const inside = table({ x: 940, y: 200 });
  space.add(inside);
  const sp = { ...table({}), rot: 0, mir: 0 };
  const got = space.find(sp, 0, 1, { n: 0 });
  assert.deepEqual(at(got), at(reference(sp, 0, env, blockedOf(env), [inside], 1)));
  assert.deepEqual(at(got), [785, 360]);
});

test('settings changed after construction change nothing', () => {
  const run = (change) => {
    const env = makeEnv({ merge: true });
    const space = new Space(env, LEAN);
    if (change) {
      Object.assign(env.p, { chair: 60, seat: 90, merge: false, rows: false, wallc: 0 });
      env.floor = null;
      env.zones = [[75, 75, 2000, 440]];
    }
    const sp = { ...tableSpecs({ p: 4 }, { chair: 45 })[0], rot: 0, mir: 0 };
    // In the opening between Saletta and Rettangolare: its chairs depend on merge.
    space.add(table({ x: 940, y: 200 }));
    const found = [];
    for (let r = 0; r < 3; r++) {
      for (let t = space.find(sp, r, 1, { n: 0 }); t; t = space.find(sp, r, 1, { n: 0 })) {
        space.add(t);
        found.push([r, ...at(t)]);
      }
    }
    return found;
  };
  const kept = run(false);
  assert.ok(kept.length > 10);
  assert.deepEqual(run(true), kept);
});

test('sizes off the grid: never closer than the gap', () => {
  const env = makeEnv({ chair: 42, seat: 47 });
  const rnd = seeded(3);
  const space = new Space(env, LEAN);
  const all = [];
  for (let step = 0; step < 60; step++) {
    const got = space.find(randomSpec(rnd, env), Math.floor(rnd() * 3), Math.floor(rnd() * 4), { n: 0 });
    if (!got) continue;
    for (const other of all) {
      assert.ok(footprintGap(footprint(got, env)[0], footprint(other, env)[0]) >= 47, `step ${step}`);
    }
    space.add(got);
    all.push(got);
  }
  assert.ok(all.length > 10);
});

test('remove undoes add, for the same table or an equal one', () => {
  const env = makeEnv();
  const space = new Space(env, LEAN);
  const sp = { ...tableSpecs({ p: 8 }, env.p)[0], rot: 0, mir: 0 };
  const find = () => at(space.find(sp, 1, 0, { n: 0 }));
  const before = find();
  const t = space.find(sp, 1, 0, { n: 0 });
  space.add(t);
  assert.notDeepEqual(find(), before);
  space.remove({ ...t, h: [...t.h] });
  assert.deepEqual(find(), before);

  space.add(t);
  t.x += 300; // changed after add: remove still takes away what was added
  space.remove(t);
  assert.deepEqual(find(), before);
  assert.throws(() => space.remove(t), /not in the space/);
});

test('lean null reserves no aisle, and only that', () => {
  const env = makeEnv({ zones: DEFAULT_ZONES });
  const spec = { sh: 'I', k: 1, a: 0, rot: 0, mir: 0, h: [0, 0], in: 1 };
  // Scanned by columns from the left, in the room the aisle to the Saletta crosses.
  const lean = new Space(env, LEAN).find(spec, RETTANGOLARE, 2, { n: 0 });
  const free = new Space(env, null).find(spec, RETTANGOLARE, 2, { n: 0 });
  assert.notDeepEqual(at(free), at(lean));
  assert.notDeepEqual(at(free), at(new Space(env, 0).find(spec, RETTANGOLARE, 2, { n: 0 })));
  const blocked = prefix(zoneMask(env.zones));
  assert.equal(sumR(env.floor.notRoomP[RETTANGOLARE], [free.x, free.y, 80, 80]), 0);
  assert.equal(sumR(blocked, [free.x, free.y, 80, 80]), 0);
});

test('a full room returns null', () => {
  const env = makeEnv();
  const space = new Space(env, LEAN);
  const sp = { ...table({}), rot: 0, mir: 0 };
  let count = 0;
  for (;;) {
    const got = space.find(sp, 0, 0, { n: 0 });
    if (!got) break;
    space.add(got);
    assert.ok(++count < 100);
  }
  assert.ok(count > 3);
  assert.equal(space.find(sp, 0, 2, { n: 0 }), null);
});

test('the counter is the same on two identical runs', () => {
  const run = () => {
    const env = makeEnv();
    const rnd = seeded(4);
    const space = new Space(env, LEAN);
    const counter = { n: 0 };
    const out = [];
    for (let step = 0; step < 40; step++) {
      const got = space.find(randomSpec(rnd, env), step % 3, step % 4, counter);
      if (got) space.add(got);
      out.push([at(got), counter.n]);
    }
    return out;
  };
  const first = run();
  assert.deepEqual(run(), first);
  assert.ok(first.at(-1)[1] > 0);
});

// The engine charges its work by this count, so a faster search has to keep it.
test('a fixed run tests the same number of positions', () => {
  const env = makeEnv();
  const rnd = seeded(5);
  const space = new Space(env, LEAN);
  const counter = { n: 0 };
  const placed = [];
  let found = 0;
  for (let step = 0; step < 200; step++) {
    const got = space.find(randomSpec(rnd, env), Math.floor(rnd() * 3), step % 4, counter);
    if (got) {
      found++;
      space.add(got);
      placed.push(got);
    } else if (placed.length) space.remove(placed.shift());
  }
  assert.deepEqual([found, counter.n], [106, 12786]);
});

test('fits answers for a table at a given place with the rules of find', () => {
  const env = makeEnv();
  const space = new Space(env, LEAN);
  const counter = { n: 0 };
  const sp = { ...tableSpecs({ p: 6 }, env.p)[0], rot: 0, mir: 0 };
  const t = space.find(sp, 0, 0, { n: 0 });
  assert.ok(space.fits(t, counter));
  assert.equal(counter.n, 1);
  assert.ok(!space.fits({ ...t, x: t.x + 1 }, counter), 'off a 5 cm step');
  assert.ok(!space.fits({ ...t, x: 0 }, counter), 'outside the rooms');
  assert.ok(!space.fits({ ...t, x: 75 }, counter), 'no room for the head chair');
  assert.equal(counter.n, 1, 'only positions tested against the placed tables count');
  space.add(t);
  assert.ok(!space.fits(t, counter));
  assert.equal(counter.n, 2);
  assert.equal(space.placed.length, 1);
});

test('fits takes a multiple of 5 in a room whose own grid ends in 2', () => {
  const env = makeEnv();
  const space = new Space(env, LEAN);
  const sp = { ...table({}), rot: 0, mir: 0 };
  const at = { ...sp, x: 1700, y: 900 };
  assert.ok(space.fits(at, { n: 0 }));
  assert.ok(space.fits({ ...at, x: 1702 }, { n: 0 }), 'the grid of the Quadrata');
  space.add(at);
  assert.ok(!space.fits(at, { n: 0 }));
  assert.ok(!space.fits({ ...at, x: 1832 }, { n: 0 }), 'within the gap, on the other grid');
  assert.ok(space.fits({ ...at, x: 1915 }, { n: 0 }));
});

test('a Space built after a change of settings or zones follows it, on the same env', () => {
  const env = makeEnv();
  const sp = { ...table({}), rot: 0, mir: 0 };
  const all = (e, lean) => {
    const space = new Space(e, lean);
    const found = [];
    for (let r = 0; r < 3; r++) {
      for (let t = space.find(sp, r, 0, { n: 0 }); t; t = space.find(sp, r, 0, { n: 0 })) {
        space.add(t);
        found.push([r, ...at(t)]);
      }
    }
    return found;
  };
  const before = all(env, LEAN);
  for (const change of [() => (env.p.wallc = 0), () => (env.p.chair = 60), () => env.zones.push([75, 75, 900, 440])]) {
    change();
    const fresh = makeEnv({ ...env.p, zones: env.zones.map((z) => [...z]) });
    assert.deepEqual(all(env, LEAN), all(fresh, LEAN));
    assert.notDeepEqual(all(env, LEAN), before);
  }
});

test('a Space built on another floor follows it, with the same settings', () => {
  const env = makeEnv();
  const sp = { ...table({}), rot: 0, mir: 0 };
  const inSaletta = (e) => new Space(e, LEAN).find(sp, 0, 0, { n: 0 });
  assert.ok(inSaletta(env));
  // A floor where the Saletta has the walls of the Rettangolare: none of its cells is its own.
  const [, walls, quadrata] = env.floor.notRoomP;
  assert.equal(inSaletta({ ...env, floor: { ...env.floor, notRoomP: [walls, walls, quadrata] } }), null);
});
