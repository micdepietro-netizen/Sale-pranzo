// Geometria di tutti i tavoli insieme: sale, sedie che entrano davvero,
// ingombri, tavoli accostati e nomi (S1, R2, Q3…).
import { bbox, behind, inter, rdist, touch } from '../core/geometry.js';
import { sumR } from '../core/grid.js';
import { NO_PASSAGE_BEHIND, ROOMS } from '../plan/rooms.js';
import { roomOfTable } from './place.js';
import { chairZones, modulesOf, rectOf } from './shape.js';

const anyInter = (A, B) => A.some((a) => B.some((b) => inter(a, b) > 0));
const anyTouch = (A, B) => A.some((a) => B.some((b) => touch(a, b)));

/**
 * @typedef {object} TableGeom
 * @property {number} r          sala, -1 fuori
 * @property {number[][]} ch     zone delle sedie che entrano, e tutte quelle scelte a mano
 * @property {number} n          posti
 * @property {number} plan       sedie previste
 * @property {number[][]} m      moduli
 * @property {number[][]} fp     ingombro: moduli e sedie
 * @property {number[]} bb       rettangolo dell'ingombro
 * @property {number} grp        gruppo di tavoli accostati
 * @property {string} id         nome del tavolo
 */

/** Geometria dei tavoli; floor è il pavimento, p le impostazioni (chair, merge). */
export function geometry(tables, { p, floor }) {
  const chair = p.chair;
  const MS = tables.map(modulesOf);
  const BB = tables.map(rectOf);
  const g = tables.map((t, i) => ({ r: roomOfTable(t, p.merge), ch: [], n: 0, m: MS[i] }));
  tables.forEach((t, i) => {
    const planned = chairZones(t, chair);
    g[i].plan = planned.length;
    for (const z of planned) {
      // A chosen seat counts wherever it falls: the person has decided.
      if (!z[5]) {
        if (g[i].r < 0 || sumR(floor.notRoomP[g[i].r], z) > 0) continue;
        if (tables.some((_, j) => j !== i && rdist(z, BB[j]) <= 0 && MS[j].some((m) => inter(z, m) > 0))) continue;
      }
      g[i].ch.push(z);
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
