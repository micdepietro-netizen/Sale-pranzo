// Capienza massima: riempie ogni sala di tavoli singoli 80 × 80.
import { N, prefix } from '../core/grid.js';
import { zoneMask } from '../plan/floor.js';
import { ROOMS } from '../plan/rooms.js';
import { analyze } from '../checks/analyze.js';
import { seatsOf } from '../tables/geom.js';
import { newTable } from '../tables/shape.js';
import { reserveAisles } from './aisles.js';
import { findPosition } from './findpos.js';

/** Toglie, dall'ultimo, i tavoli con avvisi finché non ce ne sono più (al massimo 40). */
export function prune(tables, env) {
  let ts = tables;
  for (let it = 0; it < 40; it++) {
    const a = analyze(ts, env);
    const bad = [];
    a.V.forEach((v, i) => v.length && bad.push(i));
    if (!bad.length) return ts;
    const last = bad[bad.length - 1];
    ts = ts.filter((_, i) => i !== last);
  }
  return ts;
}

/**
 * Riempie le sale con il maggior numero di posti. env.p.party deve essere
 * spento: la capienza si calcola con le regole del servizio normale.
 */
export async function fillRooms(env, hooks = {}) {
  const pause = hooks.pause || (() => Promise.resolve());
  let best = null;
  let bestSeats = -1;
  for (const lean of [0, 4]) {
    const reserved = reserveAisles(env, lean);
    let all = [];
    for (let r = 0; r < ROOMS.length; r++) {
      const zones = zoneMask(env.zones);
      const m = new Uint8Array(N);
      for (let c = 0; c < N; c++) m[c] = env.floor.notRoom[r][c] || reserved[c] || zones[c];
      const blocked = prefix(m);
      let roomBest = [];
      let roomSeats = -1;
      for (const wallOk of env.p.wall ? [true, false] : [false]) {
        for (let order = 0; order < 8; order++) {
          const ts = [];
          const placed = [];
          let f;
          while ((f = findPosition(newTable(), r, env, { blocked, placed, order, wallOk }))) {
            ts.push(f[0]);
            placed.push([f[1], f[2]]);
          }
          const kept = prune(ts, env);
          const s = seatsOf(kept, env);
          if (s > roomSeats) {
            roomSeats = s;
            roomBest = kept;
          }
        }
      }
      all = all.concat(roomBest);
      await pause();
    }
    all = prune(all, env);
    const s = seatsOf(all, env);
    if (s > bestSeats) {
      bestSeats = s;
      best = all;
    }
  }
  return best;
}
