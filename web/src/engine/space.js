// Fast search of free positions for the planning engine, with the rules of
// findPosition (layout/findpos.js, without wallOk).
//
// Per spec, orientation and room the positions valid against walls, zones and
// aisles are listed line by line (a row, or a column), as far as the scans get.
// A count grid tells the cells closer than the seat gap to a placed table: a
// position is free when its footprint covers only zeros. The cells with a count
// are also kept as bits, by row and by column, to test a span 32 cells at a time.
import { G, H, N, W, prefix, sumR, sumXYWH } from '../core/grid.js';
import { reserveAisles } from '../layout/aisles.js';
import { rowsY } from '../layout/rows.js';
import { zoneMask } from '../plan/floor.js';
import { QUADRATA, ROOMS, roomAt } from '../plan/rooms.js';
import { seatGap, wallClearance } from '../plan/rules.js';
import { freeStretches, tooCloseToWall } from '../tables/geom.js';
import { roomOfTable } from '../tables/place.js';
import {
  MODULE,
  chairZones,
  formKey,
  heightOf,
  modulesOf,
  seatZones,
  seatsKey,
  sidesOf,
  widthOf,
} from '../tables/shape.js';

/** Bit of a module position: the module itself is valid. Bit 2 << d: so is its chair on side d. */
const MODULE_OK = 1;

/** 32 bit words of a row and of a column. */
const WORDS = [W / 32, H / 32];

/** Where the places of a line are gathered before they are copied. */
const SCRATCH = new Int32Array(W);
const NONE = new Int32Array(0);
/** Cells a table takes, one bit each by row: zero outside #count. */
const STAMP = new Int32Array(H * WORDS[0]);

/** A chair zone of the module at (x, y) on side d, as chairZones() makes it. */
function chairOf(x, y, d, chair) {
  if (d === 0) return [x, y - chair, MODULE, chair, 0];
  if (d === 1) return [x + MODULE, y, chair, MODULE, 1];
  if (d === 2) return [x, y + MODULE, MODULE, chair, 2];
  return [x - chair, y, chair, MODULE, 3];
}

/** Top left corner of the module that a chair zone belongs to. */
function moduleOf([x, y, w, h, d]) {
  if (d === 0) return [x, y + h];
  if (d === 1) return [x - MODULE, y];
  if (d === 2) return [x, y - MODULE];
  return [x + w, y];
}

// The next four read the line of bits that starts at word `row`. In x & -x only
// the lowest set bit of x is left, and 31 - clz32 is the number of the highest.

/** The first bit set from lo to hi, or -1. */
function firstSet(bits, row, lo, hi) {
  const last = hi >> 5;
  let w = lo >> 5;
  let x = bits[row + w] & (-1 << (lo & 31));
  while (w < last && !x) x = bits[row + ++w];
  if (w === last) x &= -1 >>> (31 - (hi & 31));
  return x ? w * 32 + 31 - Math.clz32(x & -x) : -1;
}

/** The last bit set from lo to hi, or -1. */
function lastSet(bits, row, lo, hi) {
  const first = lo >> 5;
  let w = hi >> 5;
  let x = bits[row + w] & (-1 >>> (31 - (hi & 31)));
  while (w > first && !x) x = bits[row + --w];
  if (w === first) x &= -1 << (lo & 31);
  return x ? w * 32 + 31 - Math.clz32(x) : -1;
}

/** The last of the bits set one after the other from bit m on. */
function runEnd(bits, row, m, words) {
  let w = m >> 5;
  let x = ~bits[row + w] & (-1 << (m & 31));
  while (!x) {
    if (++w === words) return words * 32 - 1;
    x = ~bits[row + w];
  }
  return w * 32 + 30 - Math.clz32(x & -x);
}

/** The first of the bits set one after the other up to bit m. */
function runStart(bits, row, m) {
  let w = m >> 5;
  let x = ~bits[row + w] & (-1 >>> (31 - (m & 31)));
  while (!x) {
    if (--w < 0) return 0;
    x = ~bits[row + w];
  }
  return w * 32 + 32 - Math.clz32(x);
}

/**
 * The rectangles with those of a row, then those of a column, that touch made one.
 * They cover the same floor, so also the same cells within a distance, in fewer pieces.
 * The cells are the same for chairs in whole, half or tenth centimetres. With more
 * decimals a width added up here may take one line of cells more, never one less.
 */
function joinedRects(rects) {
  let out = rects.map(([x, y, w, h]) => [x, y, w, h]);
  for (const [a, b] of [
    [0, 1],
    [1, 0],
  ]) {
    // a is the axis they join along, b the one on which they must agree.
    out.sort((p, q) => p[b] - q[b] || p[b + 2] - q[b + 2] || p[a] - q[a]);
    const next = [];
    for (const r of out) {
      const last = next.at(-1);
      if (last && last[b] === r[b] && last[b + 2] === r[b + 2] && r[a] <= last[a] + last[a + 2]) {
        last[a + 2] = Math.max(last[a + 2], r[a] + r[a + 2] - last[a]);
      } else next.push(r);
    }
    out = next;
  }
  return out;
}

/**
 * The cells covered by rectangles [i0, j0, i1, j1], as runs along i:
 * triples (j, first i, length).
 */
function spans(boxes) {
  const lines = new Map();
  for (const [i0, j0, i1, j1] of boxes) {
    for (let j = j0; j < j1; j++) {
      if (!lines.has(j)) lines.set(j, []);
      lines.get(j).push([i0, i1]);
    }
  }
  const out = [];
  for (const [j, runs] of lines) {
    runs.sort((a, b) => a[0] - b[0]);
    let [from, to] = runs[0];
    const push = () => out.push(j, from, to - from);
    for (const [a, b] of runs) {
      if (a > to) {
        push();
        from = a;
      }
      to = Math.max(to, b);
    }
    push();
  }
  return Int32Array.from(out);
}

/**
 * What walls, zones and aisles allowed the last Spaces built: they cost more than
 * the rest of one, and a call builds several alike, with and without aisles. A few
 * entries, taken again only for the same floor object and equal settings, zones
 * and lean; nothing writes them.
 */
const VALID = [];
const VALID_KEPT = 4;

export class Space {
  /**
   * lean: how far the aisles are kept from the walls; null reserves no aisle.
   * gap: the least distance between two tables, when more than the settings ask.
   */
  constructor(env, lean, gap = seatGap(env.p)) {
    const { p, floor } = env;
    // Settings are copied: the panel changes them in place while the engine pauses between steps.
    this.chair = p.chair;
    this.merge = p.merge;
    this.notRoomP = floor.notRoomP;
    this.gap = gap;
    this.rowYs = p.rows ? rowsY(p) : [];
    this.grids = new Map();
    this.shapes = new Map();
    this.placed = [];
    const key = JSON.stringify([p, env.zones, lean]);
    let lastValid = VALID.find((v) => v.floor === floor && v.key === key);
    if (!lastValid) {
      // A rectangle is clear when it touches neither the cells outside the room nor these.
      const zones = zoneMask(env.zones);
      if (lean !== null) reserveAisles(env, lean).forEach((v, c) => (zones[c] |= v));
      lastValid = { floor, key, taken: prefix(zones), ok: [] };
      if (VALID.length === VALID_KEPT) VALID.shift();
      VALID.push(lastValid);
    }
    // What valid positions depend on, kept for the alignments asked for later.
    this.taken = lastValid.taken;
    this.clearance = wallClearance(p);
    this.floor = floor;
    this.rooms = ROOMS.map((R, r) => {
      // Positions go in steps of G from the room corner, which need not be a multiple of G.
      const ox = R.x % G;
      const oy = R.y % G;
      const phase = `${ox},${oy}`;
      if (!this.grids.has(phase)) {
        const bits = [new Int32Array(H * WORDS[0]), new Int32Array(W * WORDS[1])];
        this.grids.set(phase, { ox, oy, count: new Uint16Array(N), bits });
      }
      const ok = (lastValid.ok[r] ||= this.#valid(r, ox, oy));
      // First cell of the room.
      const x0 = Math.floor(R.x / G);
      const y0 = Math.floor(R.y / G);
      return { R, ok, others: new Map(), ox, oy, x0, y0, bits: this.grids.get(phase).bits };
    });
  }

  /** The module positions of room r that are valid, for corners ox, oy past a multiple of G. */
  #valid(r, ox, oy) {
    const R = ROOMS[r];
    const { floor, taken, clearance, chair } = this;
    const outside = floor.notRoomP[r];
    const chairs = [0, 1, 2, 3].map((d) => chairOf(0, 0, d, chair));
    const chairZone = [0, 0, 0, 0, 0];
    const ok = new Uint8Array(N);
    const first = (from, phase) => from + ((phase - (from % G) + G) % G);
    for (let y = first(R.y, oy); y <= R.y + R.h - MODULE; y += G) {
      for (let x = first(R.x, ox); x <= R.x + R.w - MODULE; x += G) {
        if (sumXYWH(outside, x, y, MODULE, MODULE) || sumXYWH(taken, x, y, MODULE, MODULE)) continue;
        let bits = MODULE_OK;
        for (let d = 0; d < 4; d++) {
          const [dx, dy, w, h] = chairs[d];
          if (sumXYWH(outside, x + dx, y + dy, w, h) || sumXYWH(taken, x + dx, y + dy, w, h)) continue;
          chairZone[0] = x + dx;
          chairZone[1] = y + dy;
          chairZone[2] = w;
          chairZone[3] = h;
          chairZone[4] = d;
          if (!tooCloseToWall(chairZone, r, clearance, floor)) bits |= 2 << d;
        }
        ok[((y - oy) / G) * W + (x - ox) / G] = bits;
      }
    }
    return ok;
  }

  /**
   * Takes the room of a table: modules and the chairs that lie inside its room.
   * The record needs all the fields of a table (sh, k, a, rot, mir, h, in): remove()
   * looks for an equal one by comparing them as they are.
   */
  add(table) {
    const r = roomOfTable(table, this.merge);
    const inside = (z) => !sumR(this.notRoomP[r], z);
    const chairs = r < 0 ? [] : chairZones(table, this.chair).filter((z) => !z[5] && inside(z));
    // Chosen seats stand on what the walls leave of their side, as geometry() has them.
    if (r >= 0 && table.manual)
      sidesOf(table).forEach((side, k) => {
        const n = table.sides[k];
        if (n == null) return;
        chairs.push(...seatZones(table, side, n, this.chair, freeStretches(table, side, this.chair, inside)));
      });
    const rects = joinedRects([...modulesOf(table), ...chairs]);
    this.#count(rects, 1);
    this.placed.push({ table, key: formKey(table), rects });
  }

  /** Undoes add() of the same table object, or else of an equal one, with all the fields (see add). */
  remove(table) {
    let i = this.placed.findLastIndex((x) => x.table === table);
    if (i < 0) {
      const key = formKey(table);
      i = this.placed.findLastIndex((x) => x.key === key);
    }
    if (i < 0) throw new Error('Table not in the space');
    this.#count(this.placed[i].rects, -1);
    this.placed.splice(i, 1);
  }

  /**
   * First free position for spec (with rot and mir) in room r, or null; the table is not added.
   * order: bit 0 scans from the end, bit 1 by columns instead of rows. In the Quadrata
   * straight tables with rot 0 try the rows first, as pack.js does.
   * counter.n grows by one for every position tested against the placed tables.
   */
  find(spec, r, order, counter) {
    const room = this.rooms[r];
    const shape = this.#shape(spec);
    const area = (shape.rooms[r] ||= this.#area(shape, room));
    let at = null;
    if (r === QUADRATA && this.rowYs.length && spec.sh === 'I' && !spec.rot) {
      at = this.#scan(shape, room, area, 0, false, area.rows, counter);
    }
    at ||= this.#scan(shape, room, area, order & 2 ? 1 : 0, order & 1, null, counter);
    return at && { ...spec, h: [...spec.h], x: at[0], y: at[1] };
  }

  /**
   * Whether the table is valid where it stands, with the rules of find; it is not added.
   * Unlike find it takes any position on a 5 cm step, as tables placed by hand have.
   * counter.n grows by one when it is tested against the placed tables.
   */
  fits(table, counter) {
    const { w, h, need, spans } = this.#shape(table);
    // The room of the centre, as roomOfTable finds it, without building the shape again.
    const r = roomAt(table.x + w / 2, table.y + h / 2, this.merge);
    if (r < 0) return false;
    const room = this.rooms[r];
    const { R } = room;
    const ox = table.x % G;
    const oy = table.y % G;
    const phase = `${ox},${oy}`;
    const grid = this.grids.get(phase);
    if (!grid) return false;
    if (table.x < R.x || table.y < R.y || table.x + w > R.x + R.w || table.y + h > R.y + R.h) return false;
    let { ok } = room;
    if (ox !== room.ox || oy !== room.oy) {
      if (!room.others.has(phase)) room.others.set(phase, this.#valid(r, ox, oy));
      ok = room.others.get(phase);
    }
    const bits = grid.bits[0];
    const i = (table.x - ox) / G;
    const j = (table.y - oy) / G;
    const base = j * W + i;
    for (let m = 0; m < need.length; m += 2) {
      if ((ok[base + need[m]] & need[m + 1]) !== need[m + 1]) return false;
    }
    counter.n++;
    const runs = spans[0];
    for (let s = 0; s < runs.length; s += 3) {
      const lo = i + runs[s + 1];
      if (firstSet(bits, (j + runs[s]) * WORDS[0], lo, lo + runs[s + 2] - 1) >= 0) return false;
    }
    return true;
  }

  /** Adds delta, once per table, to every cell closer than the seat gap to the rectangles. */
  #count(rects, delta) {
    const { gap } = this;
    const wordsInRow = WORDS[0];
    for (const { ox, oy, count, bits } of this.grids.values()) {
      const [rows, columns] = bits;
      // The cells are first gathered as bits in STAMP, so that each one is met once.
      let top = H;
      let bottom = 0;
      let left = wordsInRow;
      let right = 0;
      for (const [x, y, w, h] of rects) {
        const j1 = Math.min(H, Math.ceil((y + h + gap - oy) / G));
        for (let j = Math.max(0, Math.floor((y - gap - oy) / G)); j < j1; j++) {
          const edge = j * G + oy;
          const dy = Math.max(0, y - edge - G, edge - y - h);
          if (dy >= gap) continue;
          const reach = Math.sqrt(gap * gap - dy * dy);
          const lo = Math.max(0, Math.floor((x - reach - ox) / G));
          const hi = Math.min(W, Math.ceil((x + w + reach - ox) / G)) - 1;
          if (hi < lo) continue;
          if (j < top) top = j;
          if (j >= bottom) bottom = j + 1;
          if (lo >> 5 < left) left = lo >> 5;
          if (hi >> 5 >= right) right = (hi >> 5) + 1;
          for (let v = lo >> 5; v <= hi >> 5; v++) {
            let run = -1;
            if (v === lo >> 5) run = -1 << (lo & 31);
            if (v === hi >> 5) run &= -1 >>> (31 - (hi & 31));
            STAMP[j * wordsInRow + v] |= run;
          }
        }
      }
      // The count at which the bit of a cell changes: it leaves 0 or goes back to it.
      const edge = delta > 0 ? 0 : 1;
      for (let j = top; j < bottom; j++) {
        for (let v = left; v < right; v++) {
          const at = j * wordsInRow + v;
          let todo = STAMP[at];
          if (!todo) continue;
          STAMP[at] = 0;
          let flip = 0;
          for (; todo; todo &= todo - 1) {
            const bit = todo & -todo;
            const i = v * 32 + 31 - Math.clz32(bit);
            const c = j * W + i;
            const was = count[c];
            count[c] = was + delta;
            if (was === edge) {
              flip |= bit;
              columns[i * WORDS[1] + (j >> 5)] ^= 1 << (j & 31);
            }
          }
          rows[at] ^= flip;
        }
      }
    }
  }

  /** What does not change for a spec, built on first use. */
  #shape(spec) {
    const key = [spec.sh, spec.k, spec.a, spec.rot, spec.mir, spec.h, spec.in, seatsKey(spec)].join();
    let shape = this.shapes.get(key);
    if (shape) return shape;
    const origin = { ...spec, x: 0, y: 0 };
    const modules = modulesOf(origin);
    const chairs = chairZones(origin, this.chair);
    const need = new Map(modules.map(([x, y]) => [(y / G) * W + x / G, MODULE_OK]));
    for (const z of chairs) {
      const [x, y] = moduleOf(z);
      const offset = Math.round(y / G) * W + Math.round(x / G);
      need.set(offset, need.get(offset) | (2 << z[4]));
    }
    // Lengths that are not multiples of G round outward.
    const boxes = [...modules, ...chairs].map(([x, y, w, h]) => [
      Math.floor(x / G),
      Math.floor(y / G),
      Math.ceil((x + w) / G),
      Math.ceil((y + h) / G),
    ]);
    shape = {
      w: widthOf(origin),
      h: heightOf(origin),
      // Pairs: cell offset of a module, bits it needs there.
      need: Int32Array.from([...need].flat()),
      spans: [spans(boxes), spans(boxes.map(([i0, j0, i1, j1]) => [j0, i0, j1, i1]))],
      rooms: [null, null, null],
    };
    this.shapes.set(key, shape);
    return shape;
  }

  /** The lines of a shape in a room, none listed yet, and those on a Quadrata row. */
  #area(shape, { R, oy, y0 }) {
    const nx = Math.max(0, Math.floor((R.w - shape.w) / G) + 1);
    const ny = Math.max(0, Math.floor((R.h - shape.h) / G) + 1);
    const rows = this.rowYs.map((y) => (y - oy) / G - y0).filter((a) => a >= 0 && a < ny);
    return { nx, ny, lines: [new Array(ny), new Array(nx)], rows };
  }

  /**
   * The places of a line that are valid against walls, zones and aisles: the columns
   * of a row (columns = 0) or the rows of a column, as cells of the grid.
   */
  #line({ need }, { ok, x0, y0 }, { nx, ny }, a, columns) {
    const line = (columns ? x0 : y0) + a;
    const first = columns ? y0 : x0;
    const end = first + (columns ? ny : nx);
    let n = 0;
    next: for (let place = first; place < end; place++) {
      const base = columns ? place * W + line : line * W + place;
      for (let m = 0; m < need.length; m += 2) {
        if ((ok[base + need[m]] & need[m + 1]) !== need[m + 1]) continue next;
      }
      SCRATCH[n++] = place;
    }
    return n ? SCRATCH.slice(0, n) : NONE;
  }

  /**
   * First free position, from the start or from the end, as [x, y], on all the
   * lines or only on those of `only`.
   * A covered cell rules out the next positions of the same line too: they are skipped.
   */
  #scan(shape, room, area, columns, back, only, counter) {
    const { ox, oy } = room;
    const bits = room.bits[columns];
    const words = WORDS[columns];
    const lines = area.lines[columns];
    const runs = shape.spans[columns];
    const total = only ? only.length : lines.length;
    for (let q = 0; q < total; q++) {
      const a = back ? total - 1 - q : q;
      const index = only ? only[a] : a;
      const places = (lines[index] ||= this.#line(shape, room, area, index, columns));
      const line = (columns ? room.x0 : room.y0) + index;
      let k = back ? places.length - 1 : 0;
      next: while (k >= 0 && k < places.length) {
        const place = places[k];
        counter.n++;
        for (let s = 0; s < runs.length; s += 3) {
          const row = (line + runs[s]) * words;
          const from = runs[s + 1];
          const length = runs[s + 2];
          const lo = place + from;
          // The covered cell farthest along the scan allows the longest skip.
          let m = back ? firstSet(bits, row, lo, lo + length - 1) : lastSet(bits, row, lo, lo + length - 1);
          if (m < 0) continue;
          m = back ? runStart(bits, row, m) : runEnd(bits, row, m, words);
          const last = back ? m - from - length + 1 : m - from;
          // Places go up by 1 or more: the first one beyond last is at most last - place
          // entries away, and there when none is missing in between.
          if (back) {
            k = Math.max(-1, k - (place - last) - 1);
            while (k + 1 < places.length && places[k + 1] < last) k++;
          } else {
            k = Math.min(places.length, k + (last - place) + 1);
            while (places[k - 1] > last) k--;
          }
          continue next;
        }
        const [i, j] = columns ? [line, place] : [place, line];
        return [i * G + ox, j * G + oy];
      }
    }
    return null;
  }
}
