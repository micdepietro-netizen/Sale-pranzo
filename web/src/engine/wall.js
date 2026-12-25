// A table with one side against the wall, the last way to seat a group: the
// chairs of that side are missing, everything else follows the rules (the same
// as wallOk in layout/findpos.js).
import { N, cells, prefix, sumR, sumXYWH } from '../core/grid.js';
import { reserveAisles } from '../layout/aisles.js';
import { flushStrip } from '../layout/findpos.js';
import { orientations, tableSpecs } from '../layout/specs.js';
import { zoneMask } from '../plan/floor.js';
import { ROOMS } from '../plan/rooms.js';
import { MAX_PER_TABLE, SPECS, fillOrder, roomGroup, seatGap, wallClearance } from '../plan/rules.js';
import { footprintGap, tooCloseToWall } from '../tables/geom.js';
import { roomOfTable } from '../tables/place.js';
import { chairZones, heightOf, modulesOf, seatsKey, widthOf } from '../tables/shape.js';
import { moments } from '../evening/timeline.js';
import { LEAN } from './lean.js';

/** Seats a table may be planned larger than the group, to make up for the wall side. */
const EXTRA = 6;
/** Positions offered to the checks with the aisles reserved, and as many without. */
const TRIES = 6;

/** The shapes to try, grouped by number of modules, fewest first; as places.turnsBySize. */
export function wallTurns(group, env) {
  if (group.tv > 1) return [];
  const turns = new Map();
  for (let p = group.p + 1; p <= Math.min(group.p + EXTRA, MAX_PER_TABLE); p++) {
    for (const spec of tableSpecs({ p, sh: group.sh, cap: group.cap }, env.p).slice(0, SPECS)) {
      for (const [rot, mir] of orientations(spec)) {
        const probe = { ...spec, x: 0, y: 0, rot, mir };
        const key = [probe.sh, probe.k, probe.a, rot, mir, probe.h, probe.in, seatsKey(probe)].join();
        if (turns.has(key)) continue;
        const offsets = modulesOf(probe).map(([x, y]) => [x, y]);
        turns.set(key, { probe, offsets, n: offsets.length, w: widthOf(probe), h: heightOf(probe) });
      }
    }
  }
  const all = [...turns.values()];
  return [...new Set(all.map((t) => t.n))].sort((a, b) => a - b).map((n) => all.filter((t) => t.n === n));
}

// The last ones built, as in space.js: every question of a call reads the same.
const TAKEN = [];
const TAKEN_KEPT = 4;

/** What zones and, with a lean, reserved aisles take, as prefix sums. */
function takenBy(env, lean) {
  const key = JSON.stringify([env.p, env.zones, lean]);
  const known = TAKEN.find((v) => v.floor === env.floor && v.key === key);
  if (known) return known.sums;
  const sums = takenFor(env, lean);
  if (TAKEN.length === TAKEN_KEPT) TAKEN.shift();
  TAKEN.push({ floor: env.floor, key, sums });
  return sums;
}

function takenFor(env, lean) {
  const mask = zoneMask(env.zones);
  if (lean !== null) reserveAisles(env, lean).forEach((v, c) => (mask[c] |= v));
  return prefix(mask);
}

/**
 * The cells where no module of a new table can lie: closer than the gap to a
 * chair or module of a table already there. Widened by less than the gap, so
 * that no corner is refused that the exact distance allows.
 */
function crowdedBy(outlines, gap) {
  const mask = new Uint8Array(N);
  const by = 5 * Math.floor((gap * 0.7) / 5);
  for (const rects of outlines) {
    for (const [x, y, w, h] of rects) cells([x - by, y - by, w + 2 * by, h + 2 * by], (c) => (mask[c] = 1));
  }
  return prefix(mask);
}

/**
 * The footprint of a table that stands against the wall and seats the group, or
 * null: at least one chair missing, all on one side flush with the wall.
 */
function against(t, group, env, taken) {
  const { p, floor } = env;
  const r = roomOfTable(t, p.merge);
  if (r < 0) return null;
  const outside = floor.notRoomP[r];
  const modules = modulesOf(t);
  if (modules.some((m) => sumR(outside, m) || sumR(taken, m))) return null;
  // A head asked for must be a real one, not the side on the wall.
  const sides = group.cap === 'si' ? new Set(chairZones({ ...t, h: [0, 0] }, p.chair).map(String)) : null;
  const chairs = [];
  let side = null;
  for (const z of chairZones(t, p.chair)) {
    if (!sumR(outside, z) && !sumR(taken, z) && !tooCloseToWall(z, r, wallClearance(p), floor)) {
      chairs.push(z);
      continue;
    }
    if ((side !== null && side !== z[4]) || !sumR(outside, flushStrip(t, z))) return null;
    if (sides && !sides.has(String(z))) return null;
    side = z[4];
  }
  return side !== null && chairs.length >= group.p ? [...modules, ...chairs] : null;
}

const outline = (t, env) => [...modulesOf(t), ...chairZones(t, env.p.chair)];

/**
 * The test of a place for reshapeFor: against the wall, and away from the
 * tables that stay, which `held` holds at each call.
 */
export function wallCheck(group, env, held) {
  const taken = takenBy(env, LEAN);
  const gap = seatGap(env.p);
  return (t, counter) => {
    const own = against(t, group, env, taken);
    if (!own) return false;
    counter.n++;
    return [...held].every((u) => footprintGap(own, outline(u, env)) >= gap);
  };
}

// The positions along the walls of each floor, by room and size of table.
const known = new WeakMap();

/** The positions of a w by h table that lies in the room and touches a wall with a side, row by row. */
function alongWalls(floor, r, w, h) {
  if (!known.has(floor)) known.set(floor, new Map());
  const key = `${r} ${w} ${h}`;
  let out = known.get(floor).get(key);
  if (out) return out;
  known.get(floor).set(key, (out = []));
  const R = ROOMS[r];
  const outside = floor.notRoomP[r];
  const wall = (x, y, width, height) => sumXYWH(outside, x, y, width, height) > 0;
  for (let y = R.y; y <= R.y + R.h - h; y += 5) {
    for (let x = R.x; x <= R.x + R.w - w; x += 5) {
      if (wall(x, y, w, h)) continue;
      if (wall(x, y - 5, w, 5) || wall(x, y + h, w, 5) || wall(x - 5, y, 5, h) || wall(x + w, y, 5, h))
        out.push([x, y]);
    }
  }
  return out;
}

/**
 * The lists with one new table against the wall for the group, set up before
 * opening: at most TRIES with the aisles reserved, then as many without, where
 * the checks decide whether the way stays open. None beyond the stock.
 */
export function* wallTables(group, tables, env, stock) {
  const standing = moments(tables).map(({ idx }) => idx.reduce((n, i) => n + modulesOf(tables[i]).length, 0));
  const left = stock == null ? Infinity : stock - Math.max(...standing);
  const sizes = wallTurns(group, env).filter(([t]) => t.n <= left);
  const all = fillOrder(env.order, ROOMS);
  const rooms =
    group.room < 0
      ? all
      : [group.room, ...all.filter((r) => r !== group.room && roomGroup(r, env.p) === roomGroup(group.room, env.p))];
  const others = tables.map((t) => outline(t, env));
  const gap = seatGap(env.p);
  const near = crowdedBy(others, gap);
  const seen = new Set();
  for (const lean of sizes.length ? [LEAN, null] : []) {
    const taken = takenBy(env, lean);
    let tries = TRIES;
    for (const turns of sizes) {
      for (const r of rooms) {
        for (const { probe, offsets, w, h } of turns) {
          for (const [x, y] of alongWalls(env.floor, r, w, h)) {
            if (offsets.some(([dx, dy]) => sumXYWH(near, x + dx, y + dy, 80, 80))) continue;
            const t = { ...probe, h: [...probe.h], x, y, p: group.id };
            const own = against(t, group, env, taken);
            if (!own || others.some((o) => footprintGap(o, own) < gap)) continue;
            const key = JSON.stringify(t);
            if (seen.has(key)) continue;
            seen.add(key);
            yield [...tables, t];
            if (!--tries) break;
            // One place for each shape in each room: the next ones are much alike.
            break;
          }
          if (!tries) break;
        }
        if (!tries) break;
      }
      if (!tries) break;
    }
  }
}
