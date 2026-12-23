// Fast search of free positions for the planning engine, with the rules of
// findPosition (layout/findpos.js, without wallOk).
//
// Per spec, orientation and room the positions valid against walls, zones and
// aisles are listed once. A count grid tells the cells closer than the seat gap
// to a placed table: a position is free when its footprint covers only zeros.
import { G, H, N, W, prefix, sumR, sumXYWH } from '../core/grid.js';
import { reserveAisles } from '../layout/aisles.js';
import { rowsY } from '../layout/rows.js';
import { zoneMask } from '../plan/floor.js';
import { QUADRATA, ROOMS } from '../plan/rooms.js';
import { seatGap, wallClearance } from '../plan/rules.js';
import { tooCloseToWall } from '../tables/geom.js';
import { roomOfTable } from '../tables/place.js';
import { MODULE, chairZones, heightOf, modulesOf, widthOf } from '../tables/shape.js';

/** Bit of a module position: the module itself is valid. Bit 2 << d: so is its chair on side d. */
const MODULE_OK = 1;

/** A listed position is line * LINE + place in the line (rows: y, x; columns: x, y). */
const LINE = 1024;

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

/**
 * The cells covered by rectangles [i0, j0, i1, j1], as runs along i:
 * triples (offset of the first cell, first i, length).
 */
function spans(boxes, strideI, strideJ) {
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
    const push = () => out.push(j * strideJ + from * strideI, from, to - from);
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

const keyOf = (t) => [t.x, t.y, t.sh, t.k, t.a, t.rot || 0, t.mir ? 1 : 0, t.h, t.in].join();

export class Space {
  constructor(env, lean) {
    const { p, floor } = env;
    // Settings are copied: the panel changes them in place while the engine pauses between steps.
    this.chair = p.chair;
    this.merge = p.merge;
    this.notRoomP = floor.notRoomP;
    this.gap = seatGap(p);
    this.rowYs = p.rows ? rowsY(p) : [];
    this.grids = new Map();
    this.shapes = new Map();
    this.placed = [];
    this.mark = new Int32Array(N);
    this.serial = 0;
    const reserved = reserveAisles(env, lean);
    const zones = zoneMask(env.zones);
    const clearance = wallClearance(p);
    this.rooms = ROOMS.map((R, r) => {
      const mask = new Uint8Array(N);
      for (let c = 0; c < N; c++) mask[c] = floor.notRoom[r][c] || reserved[c] || zones[c];
      const blocked = prefix(mask);
      // Positions go in steps of G from the room corner, which need not be a multiple of G.
      const ox = R.x % G;
      const oy = R.y % G;
      const phase = `${ox},${oy}`;
      if (!this.grids.has(phase)) this.grids.set(phase, { ox, oy, count: new Uint16Array(N) });
      const ok = new Uint8Array(N);
      for (let y = R.y; y <= R.y + R.h - MODULE; y += G) {
        for (let x = R.x; x <= R.x + R.w - MODULE; x += G) {
          if (sumXYWH(blocked, x, y, MODULE, MODULE)) continue;
          let bits = MODULE_OK;
          for (let d = 0; d < 4; d++) {
            const z = chairOf(x, y, d, p.chair);
            if (!sumR(blocked, z) && !tooCloseToWall(z, r, clearance, floor)) bits |= 2 << d;
          }
          ok[((y - oy) / G) * W + (x - ox) / G] = bits;
        }
      }
      return { R, ok, ox, oy, count: this.grids.get(phase).count };
    });
  }

  /**
   * Takes the room of a table: modules and the chairs that lie inside its room.
   * The record needs all the fields of a table (sh, k, a, rot, mir, h, in): remove()
   * looks for an equal one by comparing them as they are.
   */
  add(table) {
    const r = roomOfTable(table, this.merge);
    const chairs = r < 0 ? [] : chairZones(table, this.chair).filter((z) => !sumR(this.notRoomP[r], z));
    const rects = [...modulesOf(table), ...chairs];
    this.#count(rects, 1);
    this.placed.push({ table, key: keyOf(table), rects });
  }

  /** Undoes add() of the same table object, or else of an equal one, with all the fields (see add). */
  remove(table) {
    let i = this.placed.findLastIndex((x) => x.table === table);
    if (i < 0) {
      const key = keyOf(table);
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
    const shape = this.#shape(spec, r);
    let at = null;
    if (r === QUADRATA && this.rowYs.length && spec.sh === 'I' && !spec.rot) {
      shape.rowList ||= this.#inRows(this.#list(shape, room, 0), room);
      at = this.#scan(shape, room, shape.rowList, 0, false, counter);
    }
    if (!at) {
      const columns = order & 2 ? 1 : 0;
      at = this.#scan(shape, room, this.#list(shape, room, columns), columns, order & 1, counter);
    }
    return at && { ...spec, h: [...spec.h], x: at[0], y: at[1] };
  }

  /** Adds delta, once per table, to every cell closer than the seat gap to the rectangles. */
  #count(rects, delta) {
    const { gap, mark } = this;
    for (const { ox, oy, count } of this.grids.values()) {
      const serial = ++this.serial;
      for (const [x, y, w, h] of rects) {
        const j1 = Math.min(H, Math.ceil((y + h + gap - oy) / G));
        for (let j = Math.max(0, Math.floor((y - gap - oy) / G)); j < j1; j++) {
          const top = j * G + oy;
          const dy = Math.max(0, y - top - G, top - y - h);
          if (dy >= gap) continue;
          const reach = Math.sqrt(gap * gap - dy * dy);
          const i1 = Math.min(W, Math.ceil((x + w + reach - ox) / G));
          for (let i = Math.max(0, Math.floor((x - reach - ox) / G)); i < i1; i++) {
            const c = j * W + i;
            if (mark[c] === serial) continue;
            mark[c] = serial;
            count[c] += delta;
          }
        }
      }
    }
  }

  /** What does not change for a spec in a room, built on first use. */
  #shape(spec, r) {
    const key = [r, spec.sh, spec.k, spec.a, spec.rot, spec.mir, spec.h, spec.in].join();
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
      need: [...need],
      spans: [
        spans(boxes, 1, W),
        spans(
          boxes.map(([i0, j0, i1, j1]) => [j0, i0, j1, i1]),
          W,
          1,
        ),
      ],
      lists: [null, null],
      rowList: null,
    };
    this.shapes.set(key, shape);
    return shape;
  }

  /** Positions valid against walls, zones and aisles, by rows (columns = 0) or by columns. */
  #list(shape, room, columns) {
    if (shape.lists[columns]) return shape.lists[columns];
    const { R, ok } = room;
    const x0 = Math.floor(R.x / G);
    const y0 = Math.floor(R.y / G);
    const nx = Math.floor((R.w - shape.w) / G) + 1;
    const ny = Math.floor((R.h - shape.h) / G) + 1;
    const out = [];
    for (let a = 0; a < (columns ? nx : ny); a++) {
      for (let b = 0; b < (columns ? ny : nx); b++) {
        const i = x0 + (columns ? a : b);
        const j = y0 + (columns ? b : a);
        const base = j * W + i;
        if (shape.need.every(([offset, bits]) => (ok[base + offset] & bits) === bits)) {
          out.push(columns ? i * LINE + j : j * LINE + i);
        }
      }
    }
    return (shape.lists[columns] = Int32Array.from(out));
  }

  /** The positions of a list by rows that lie on one of the Quadrata rows. */
  #inRows(list, room) {
    const lines = new Set(this.rowYs.map((y) => (y - room.oy) / G));
    return list.filter((key) => lines.has(Math.floor(key / LINE)));
  }

  /**
   * First free position of the list, from its start or its end, as [x, y].
   * A covered cell rules out the next positions of the same line too: they are skipped.
   */
  #scan(shape, room, list, columns, back, counter) {
    const { count, ox, oy } = room;
    const runs = shape.spans[columns];
    const stride = columns ? W : 1;
    const end = columns ? H : W;
    const step = back ? -1 : 1;
    let k = back ? list.length - 1 : 0;
    next: while (k >= 0 && k < list.length) {
      const line = Math.floor(list[k] / LINE);
      const place = list[k] % LINE;
      const base = columns ? place * W + line : line * W + place;
      counter.n++;
      for (let s = 0; s < runs.length; s += 3) {
        const start = base + runs[s];
        const from = runs[s + 1];
        const length = runs[s + 2];
        // The covered cell farthest along the scan allows the longest skip.
        for (let t = back ? 0 : length - 1; t >= 0 && t < length; t -= step) {
          let c = start + t * stride;
          if (!count[c]) continue;
          let m = place + from + t;
          while (m + step >= 0 && m + step < end && count[c + step * stride]) {
            m += step;
            c += step * stride;
          }
          const last = line * LINE + Math.max(0, back ? m - from - length + 1 : m - from);
          do k += step;
          while (k >= 0 && k < list.length && (back ? list[k] >= last : list[k] <= last));
          continue next;
        }
      }
      const [i, j] = columns ? [line, place] : [place, line];
      return [i * G + ox, j * G + oy];
    }
    return null;
  }
}
