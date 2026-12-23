// Ricerca della prima posizione libera per un tavolo in una sala.
import { bbox } from '../core/geometry.js';
import { sumR, sumXYWH } from '../core/grid.js';
import { ROOMS } from '../plan/rooms.js';
import { seatGap, wallClearance } from '../plan/rules.js';
import { footprintGap, tooCloseToWall } from '../tables/geom.js';
import { chairZones, heightOf, modulesOf, rectOf, widthOf } from '../tables/shape.js';

/** Striscia di 5 cm oltre il bordo del tavolo dalla parte di una sedia mancante. */
export function flushStrip(t, z) {
  const T = rectOf(t);
  switch (z[4]) {
    case 0:
      return [z[0], T[1] - 5, z[2], 5];
    case 2:
      return [z[0], T[1] + T[3], z[2], 5];
    case 3:
      return [T[0] - 5, z[1], 5, z[3]];
    default:
      return [T[0] + T[2], z[1], 5, z[3]];
  }
}

/**
 * Cerca, a passi di 5 cm, la prima posizione valida per il tavolo t nella sala r.
 *
 * opts.blocked   somme cumulate delle celle vietate (fuori sala, corsie, zone libere)
 * opts.placed    ingombri già piazzati, come [rettangoli, rettangolo esterno]
 * opts.order     bit 1: x da destra; bit 2: y dal basso; bit 4: prima le colonne
 * opts.wallOk    accetta sedie mancanti solo se il tavolo è a filo del muro
 * opts.accept    controllo aggiuntivo (t, ingombro, rettangolo esterno) => boolean
 * opts.occupied  somme cumulate delle celle troppo vicine ai tavoli già piazzati
 * opts.rows      se c'è, prova solo queste y
 * @returns {[object, number[][], number[]] | null} tavolo, ingombro e rettangolo esterno
 */
export function findPosition(t, r, env, opts) {
  const { p, floor } = env;
  const { blocked, placed, order = 0, wallOk = false, accept = null, occupied = null, rows = null } = opts;
  const R = ROOMS[r];
  const w = widthOf(t);
  const h = heightOf(t);
  const gap = seatGap(p);
  const clearance = wallClearance(p);
  const origin = { ...t, x: 0, y: 0 };
  const relModules = modulesOf(origin);
  const relChairs = chairZones(origin, p.chair);
  const xs = [];
  const ys = [];
  for (let x = R.x; x <= R.x + R.w - w; x += 5) xs.push(x);
  if (rows) ys.push(...rows.filter((y) => y >= R.y && y <= R.y + R.h - h));
  else for (let y = R.y; y <= R.y + R.h - h; y += 5) ys.push(y);
  if (order & 1) xs.reverse();
  if (order & 2) ys.reverse();
  const outer = order & 4 ? xs : ys;
  const inner = order & 4 ? ys : xs;

  const nm = relModules.length;
  const nz = relChairs.length;
  const free = (P, x, y) => {
    for (let i = 0; i < nm; i++) {
      const m = relModules[i];
      if (sumXYWH(P, m[0] + x, m[1] + y, 80, 80)) return false;
    }
    return true;
  };
  for (const a of outer) {
    for (const b of inner) {
      const x = order & 4 ? a : b;
      const y = order & 4 ? b : a;
      if (!free(blocked, x, y) || (occupied && !free(occupied, x, y))) continue;
      const u = { ...t, x, y };
      const fp = relModules.map((m) => [m[0] + x, m[1] + y, 80, 80]);
      let ok = true;
      let seats = 0;
      for (let i = 0; i < nz; i++) {
        const z0 = relChairs[i];
        const z = [z0[0] + x, z0[1] + y, z0[2], z0[3], z0[4]];
        if (!sumR(blocked, z) && !tooCloseToWall(z, r, clearance, floor)) {
          fp.push(z);
          seats++;
        } else if (!wallOk || !sumR(floor.notRoomP[r], flushStrip(u, z))) {
          ok = false;
          break;
        }
      }
      if (!ok || (wallOk && seats < 2)) continue;
      if (occupied && fp.some((q) => sumR(occupied, q))) continue;
      const bb = bbox(fp);
      if (placed.some((f) => footprintGap(f[0], fp, f[1], bb, gap) < gap)) continue;
      if (accept && !accept(u, fp, bb)) continue;
      return [u, fp, bb];
    }
  }
  return null;
}
