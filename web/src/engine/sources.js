// Where the modules of a reshaped table can come from and where it can go.
import { G } from '../core/grid.js';
import { MAX_SLIDE, pair } from '../evening/moves.js';
import { ROOMS } from '../plan/rooms.js';
import { MODULE, modulesOf } from '../tables/shape.js';

export const cornersOf = (t) => modulesOf(t).map(([x, y]) => [x, y]);
export const byPlace = (a, b) => a[1] - b[1] || a[0] - b[0];
const distance2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
/** Squared distance between the two nearest modules. */
const apart = (a, b) => Math.min(...a.flatMap((c) => b.map((d) => distance2(c, d))));

/**
 * For each usable record and each shape, the record and its neighbours, nearest
 * first, until they have the modules of the shape; the nearest sets first.
 */
export function sourceSets(usable, specs) {
  const corners = new Map(usable.map((t) => [t, cornersOf(t).sort(byPlace)]));
  const inPlace = [...usable].sort((a, b) => byPlace(corners.get(a)[0], corners.get(b)[0]));
  const sets = new Map();
  for (const centre of inPlace) {
    const around = inPlace
      .map((t, i) => ({ t, i, d: t === centre ? -1 : apart(corners.get(centre), corners.get(t)) }))
      .sort((a, b) => a.d - b.d || a.i - b.i);
    specs.forEach(({ n }, rank) => {
      // Farther than this no module can reach a table that the centre reaches too.
      const reach = (2 * MAX_SLIDE + n * MODULE) ** 2;
      const chosen = [];
      let count = 0;
      let spread = 0;
      for (const { t, i, d } of around) {
        if (count >= n || d > reach) break;
        chosen.push(i);
        count += corners.get(t).length;
        spread += Math.max(0, d);
      }
      if (count < n) return;
      const key = `${rank} ${chosen.sort((a, b) => a - b)}`;
      if (sets.has(key) && sets.get(key).spread <= spread) return;
      const members = chosen.map((i) => inPlace[i]);
      sets.set(key, { rank, key, spread, members, corners: members.flatMap((t) => corners.get(t)) });
    });
  }
  return [...sets.values()].sort(
    (a, b) => a.spread - b.spread || a.rank - b.rank || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
  );
}

/** A number for a module corner: positions are whole centimetres. */
const keyOf = (x, y) => x * 65536 + y;

/**
 * Places for a table of modules at `offsets` that pass `fits` and keep `kept`
 * of the modules where a source module is, each other module with a source of
 * its own that can slide there.
 */
export function* positions(offsets, corners, kept, rooms, reaches, fits) {
  const taken = new Map(corners.map((c, i) => [keyOf(...c), i]));
  const used = new Uint8Array(corners.length);
  const reach = [];
  const rest = [];
  const good = ([x, y]) => {
    used.fill(0);
    rest.length = 0;
    let same = 0;
    for (const [dx, dy] of offsets) {
      const source = taken.get(keyOf(x + dx, y + dy));
      if (source === undefined) rest.push([x + dx, y + dy]);
      else {
        used[source] = 1;
        same++;
      }
    }
    if (same !== kept || !fits(x, y)) return false;
    const options = [];
    for (const d of rest) {
      const from = [];
      for (let i = 0; i < corners.length; i++) {
        const s = corners[i];
        if (!used[i] && distance2(s, d) <= MAX_SLIDE ** 2 && (reach[i] ||= reaches(s))(d)) from.push(i);
      }
      if (!from.length) return false;
      options.push(from);
    }
    return pair(options).size === rest.length;
  };
  if (kept) {
    const all = corners.flatMap(([x, y]) => offsets.map(([dx, dy]) => [x - dx, y - dy]));
    yield* [...new Map(all.map((c) => [String(c), c])).values()].sort(byPlace).filter(good);
    return;
  }
  // Every module, the outer ones too, has to be at most one slide from a source.
  const xs = corners.map((c) => c[0]);
  const ys = corners.map((c) => c[1]);
  const right = Math.max(...xs) + MAX_SLIDE - Math.max(...offsets.map((o) => o[0]));
  const bottom = Math.max(...ys) + MAX_SLIDE - Math.max(...offsets.map((o) => o[1]));
  for (const r of rooms) {
    const R = ROOMS[r];
    // On the grid of the room.
    const first = (lo, from) => from + Math.max(0, Math.ceil((lo - from) / G)) * G;
    const x1 = Math.min(R.x + R.w - MODULE, right);
    const y1 = Math.min(R.y + R.h - MODULE, bottom);
    for (let y = first(Math.min(...ys) - MAX_SLIDE, R.y); y <= y1; y += G) {
      for (let x = first(Math.min(...xs) - MAX_SLIDE, R.x); x <= x1; x += G) {
        if (good([x, y])) yield [x, y];
      }
    }
  }
}
