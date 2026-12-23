// Where a reshaped table can stand and which free modules can slide into it: the
// places to try and the cheap tests they have to pass. A module is
// {at: [x, y], table: its record}; a turn is one shape of the table in one
// orientation, {probe, offsets, n, w, h}, with offsets from its corner.
import { rdist } from '../core/geometry.js';
import { G } from '../core/grid.js';
import { MAX_SLIDE, distance2, pair } from '../evening/moves.js';
import { orientations, tableSpecs } from '../layout/specs.js';
import { roomAt } from '../plan/rooms.js';
import { seatGap } from '../plan/rules.js';
import { MODULE, heightOf, modulesOf, widthOf } from '../tables/shape.js';

export const cornersOf = (t) => modulesOf(t).map(([x, y]) => [x, y]);
export const cornerKey = ([x, y]) => x * 65536 + y;
export const byRow = (a, b) => a[1] - b[1] || a[0] - b[0];

// Unit vectors written out: Math.cos need not give the same digits in every browser.
const QUARTER = [
  [1, 0],
  [0.92, 0.38],
  [0.71, 0.71],
  [0.38, 0.92],
];
const DIRECTIONS = QUARTER.flatMap(([c, s]) => [
  [c, s],
  [-s, c],
  [-c, -s],
  [s, -c],
]);

/** Shapes tried for the table, the best first, as when the evening is planned. */
const SPECS = 3;

/** Work charged to the counter, in units of about 0.3 microseconds. */
export const COST = {
  minute: 160,
  record: 250,
  place: 4,
  sources: 14,
  considered: 3,
  settle: 140,
  seated: 7000,
  reach: 700,
  check: 2500,
  moves: 8000,
};

/** Blocks of joined modules a table may be taken out of, the smallest ones first. */
const BLOCKS = 3;

/** Places tried out of blocks in one call: large blocks have thousands. */
export const SLIDE_PLACES = 1500;

/** For each module, the joined modules it is one of: the same array for all of them. */
export function joined(free, byKey) {
  const blocks = new Map();
  for (const { at } of free) {
    if (blocks.has(cornerKey(at))) continue;
    const block = [at];
    blocks.set(cornerKey(at), block);
    for (const [x, y] of block) {
      for (const next of [
        [x + MODULE, y],
        [x - MODULE, y],
        [x, y + MODULE],
        [x, y - MODULE],
      ]) {
        const key = cornerKey(next);
        if (!byKey.has(key) || blocks.has(key)) continue;
        blocks.set(key, block);
        block.push(next);
      }
    }
  }
  return blocks;
}

/** Collects places of a table, each turn and corner once. */
function collector(turns) {
  const places = [];
  const seen = turns.map(() => new Set());
  const add = (turn, x, y) => {
    const key = cornerKey([x, y]);
    if (seen[turn].has(key)) return false;
    seen[turn].add(key);
    places.push({ turn, x, y });
    return true;
  };
  return { places, add };
}

/** The places that put a module of the table, turned in one of its ways, on a free module. */
export function anchored(turns, free) {
  const { places, add } = collector(turns);
  turns.forEach(({ offsets }, turn) => {
    for (const { at } of free) for (const [dx, dy] of offsets) add(turn, at[0] - dx, at[1] - dy);
  });
  return places;
}

/**
 * The places that take a whole table out of a block of more joined modules: a
 * module of the block slides to one of a few points around it. Only here may
 * every module of the table move. Only the straight shape listed first, shortest
 * slides first, and `budget.n` places at most, which it counts down.
 */
export function slides(turns, free, blocks, env, budget, counter) {
  const { n } = turns[0];
  const { places, add } = collector(turns);
  const straight = turns.find((t) => t.probe.sh === 'I');
  if (!straight) return places;
  const lines = turns.flatMap((t, turn) =>
    t.probe.sh === 'I' && String(t.probe.h) === String(straight.probe.h) ? [turn] : [],
  );
  const larger = [...new Set(free.map((m) => blocks.get(cornerKey(m.at))))].filter((b) => b.length > n);
  larger.sort((a, b) => a.length - b.length || byRow(a[0], b[0]));
  const gap = seatGap(env.p);
  // A shorter slide leaves the chairs of the two parts facing each other too closely.
  const clear = gap + 2 * env.p.chair;
  const third = (MAX_SLIDE - clear) / 3;
  const lengths = clear <= MAX_SLIDE ? [...new Set([0, 1, 2, 3].map((i) => clear + i * third))] : [];
  for (const d of lengths) {
    for (const [c, s] of DIRECTIONS) {
      // Towards zero, so that the slide is never longer than d.
      const sx = G * Math.trunc((c * d) / G);
      const sy = G * Math.trunc((s * d) / G);
      for (const block of larger.slice(0, BLOCKS)) {
        for (const at of block) {
          for (const turn of lines) {
            for (const [dx, dy] of turns[turn].offsets) {
              if (budget.n <= 0) return places;
              counter.n += COST.considered;
              const x = at[0] + sx - dx;
              const y = at[1] + sy - dy;
              // Only n modules of the block can get out of the way of the table and its chairs.
              const rect = [x, y, turns[turn].w, turns[turn].h];
              if (crowded(rect, block, gap + env.p.chair) <= n && add(turn, x, y)) budget.n--;
            }
          }
        }
      }
    }
  }
  return places;
}

/** How many modules of the block are closer than this to the rectangle. */
const crowded = (rect, block, near) => block.filter(([x, y]) => rdist(rect, [x, y, MODULE, MODULE]) < near).length;

/**
 * For each module of the table that is not on a free one, the free modules that
 * can slide to it, nearest first; null when one of them has none.
 */
export function sourcesFor(rest, used, free, reaches) {
  const options = [];
  for (const d of rest) {
    const from = [];
    for (let i = 0; i < free.length; i++) {
      if (used.has(i)) continue;
      const far = distance2(free[i].at, d);
      if (far <= MAX_SLIDE ** 2 && (!reaches || reaches(free[i].at)(d))) from.push([far, i]);
    }
    if (!from.length) return null;
    options.push(from.sort((a, b) => a[0] - b[0] || a[1] - b[1]));
  }
  return options;
}

/** The shapes of the group in their orientations, by number of modules, fewest first. */
export function turnsBySize(group, env) {
  const specs = tableSpecs({ p: group.p, sh: group.sh, cap: group.cap }, env.p).slice(0, SPECS);
  const turns = specs.flatMap((spec) =>
    orientations(spec).map(([rot, mir]) => {
      const probe = { ...spec, x: 0, y: 0, rot, mir };
      const offsets = cornersOf(probe);
      return { probe, offsets, n: offsets.length, w: widthOf(probe), h: heightOf(probe) };
    }),
  );
  return [...new Set(turns.map((t) => t.n))].sort((a, b) => a - b).map((n) => turns.filter((t) => t.n === n));
}

/** The modules of the table that are on free ones, and the others. */
export function cover({ x, y }, { offsets }, byKey) {
  const used = new Set();
  const rest = [];
  for (const [dx, dy] of offsets) {
    const i = byKey.get(cornerKey([x + dx, y + dy]));
    if (i === undefined) rest.push([x + dx, y + dy]);
    else used.add(i);
  }
  return { used, rest };
}

/**
 * The cheap tests of a place, obstacles that stay already in the space. What
 * fails here fails at every earlier minute too.
 * @returns the place with its moves and their squared length, or null
 */
export function screen(place, turns, moment, state) {
  const { limits, space, counter, rooms, env } = state;
  const turn = turns[place.turn];
  const { n, probe, w, h } = turn;
  counter.n += COST.place;
  const { used, rest } = cover(place, turn, moment.byKey);
  if (rest.length > (limits.maxMoves ?? n)) return null;
  if (!rooms.includes(roomAt(place.x + w / 2, place.y + h / 2, env.p.merge))) return null;
  probe.x = place.x;
  probe.y = place.y;
  if (!space.fits(probe, counter)) return null;
  counter.n += COST.sources * rest.length;
  const options = sourcesFor(rest, used, moment.free);
  if (!options || pair(options.map((o) => o.map(([, i]) => i))).size < rest.length) return null;
  return { ...place, moving: rest.length, travel: options.reduce((s, o) => s + o[0][0], 0) };
}

export const preference = (a, b) =>
  a.moving - b.moving || a.travel - b.travel || a.y - b.y || a.x - b.x || a.turn - b.turn;
