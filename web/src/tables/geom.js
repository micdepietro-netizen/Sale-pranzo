// Geometria di tutti i tavoli insieme: sale, sedie che entrano davvero,
// ingombri, tavoli accostati e nomi (S1, R2, Q3…).
import { bbox, behind, inter, rdist, touch } from '../core/geometry.js';
import { sumR } from '../core/grid.js';
import { NO_PASSAGE_BEHIND, ROOMS } from '../plan/rooms.js';
import { roomOfTable } from './place.js';
import { MODULE, chairZones, modulesOf, rectOf, seatZones, sidesOf } from './shape.js';
import { plain, sideSeats } from './sides.js';

const anyInter = (A, B) => A.some((a) => B.some((b) => inter(a, b) > 0));
const anyTouch = (A, B) => A.some((a) => B.some((b) => touch(a, b)));

/**
 * @typedef {object} TableGeom
 * @property {number} r          sala, -1 fuori
 * @property {number[][]} ch     zone delle sedie che entrano; quelle scelte a mano nei tratti liberi
 * @property {()=>{n:number,normal:number,free:number,blocked:boolean}[]} sides for each side of
 *   sidesOf: its seats, those of the normal rule, the free cm, and whether it has none free
 * @property {number} n          posti
 * @property {number} plan       sedie previste
 * @property {number[][]} m      moduli
 * @property {number[][]} fp     ingombro: moduli e sedie
 * @property {number[]} bb       rettangolo dell'ingombro
 * @property {number} grp        gruppo di tavoli accostati
 * @property {string} id         nome del tavolo
 */

/**
 * The stretches of a side where there is room, as [from, to] in cm along it: the
 * modules whose normal chair `fits`, whatever heads, inner side and corners say.
 */
export function freeStretches(t, side, chair, fits) {
  const out = [];
  seatZones(t, side, side.length / MODULE, chair).forEach((z, i) => {
    if (!fits(z)) return;
    const from = i * MODULE;
    if (out.at(-1)?.[1] === from) out.at(-1)[1] += MODULE;
    else out.push([from, from + MODULE]);
  });
  return out;
}

/** Geometria dei tavoli; floor è il pavimento, p le impostazioni (chair, merge). */
export function geometry(tables, { p, floor }) {
  const chair = p.chair;
  const MS = tables.map(modulesOf);
  const BB = tables.map(rectOf);
  // No chair goes into a wall, outside the rooms or against a table: the whole rule of room.
  const inRoom = (i, z) =>
    g[i].r >= 0 &&
    !(sumR(floor.notRoomP[g[i].r], z) > 0) &&
    !tables.some((_, j) => j !== i && rdist(z, BB[j]) <= 0 && MS[j].some((m) => inter(z, m) > 0));
  // A method, not a value: the page copies these objects at every step of a drag.
  // It tells of the table where it stood then, as ch does.
  function sides() {
    const i = MS.indexOf(this.m);
    const [x, y] = [0, 1].map((k) => Math.min(...this.m.map((m) => m[k])));
    const t = { ...tables[i], x, y };
    const fits = (z) => inRoom(i, z);
    const now = sideSeats(t, this.ch);
    const normal = sideSeats(t, chairZones(plain(t), chair).filter(fits));
    return sidesOf(t).map((side, k) => {
      const free = freeStretches(t, side, chair, fits).reduce((s, [a, b]) => s + b - a, 0);
      return { n: now[k], normal: normal[k], free, blocked: !free };
    });
  }
  const g = tables.map((t, i) => ({ r: roomOfTable(t, p.merge), ch: [], n: 0, m: MS[i], sides }));
  tables.forEach((t, i) => {
    const planned = chairZones(t, chair);
    g[i].plan = planned.length;
    for (const z of planned) if (!z[5] && inRoom(i, z)) g[i].ch.push(z);
    if (t.manual) {
      const fits = (z) => inRoom(i, z);
      sidesOf(t).forEach((side, k) => {
        const n = t.sides?.[k];
        if (n != null) g[i].ch.push(...seatZones(t, side, n, chair, freeStretches(t, side, chair, fits)));
      });
    }
    g[i].n = g[i].ch.length;
    g[i].fp = [...MS[i], ...g[i].ch];
    g[i].bb = bbox(g[i].fp);
  });

  const parent = tables.map((_, i) => i);
  const root = (i) => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  for (let i = 0; i < tables.length; i++) {
    for (let j = i + 1; j < tables.length; j++) {
      if (rdist(BB[i], BB[j]) <= 0 && anyTouch(MS[i], MS[j]) && !anyInter(MS[i], MS[j])) parent[root(i)] = root(j);
    }
  }
  g.forEach((x, i) => (x.grp = root(i)));

  const order = tables
    .map((_, i) => i)
    .sort((a, b) => g[a].r - g[b].r || tables[a].y - tables[b].y || tables[a].x - tables[b].x);
  const count = [0, 0, 0];
  for (const i of order) {
    const r = g[i].r;
    g[i].id = r < 0 ? '?' : ROOMS[r].k + ++count[r];
  }
  return g;
}

/** I moduli di due tavoli si sovrappongono. */
export const modulesOverlap = anyInter;

/** Distanza minima tra due ingombri; con i rettangoli esterni salta il calcolo se sono già lontani. */
export function footprintGap(a, b, ba, bb, gap) {
  if (ba && bb) {
    const d = rdist(ba, bb);
    if (d >= gap) return d;
  }
  let m = Infinity;
  for (const x of a)
    for (const y of b) {
      const d = rdist(x, y);
      if (d < m) m = d;
    }
  return m;
}

/** Dietro la sedia non resta lo spazio minimo dal muro (fuori dalla fascia dei pilastri). */
export function tooCloseToWall(z, room, clearance, floor) {
  if (!clearance) return false;
  const b = behind(z, clearance);
  if (inter(b, NO_PASSAGE_BEHIND) > 0) return false;
  return sumR(floor.notRoomP[room], b) > 0;
}

/** Posti totali. */
export function seatsOf(tables, env) {
  return geometry(tables, env).reduce((s, x) => s + x.n, 0);
}
