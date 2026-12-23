// Corsie da tenere libere durante la disposizione automatica: dall'ingresso
// della Rettangolare verso la Saletta, e l'ingresso della Quadrata.
import { edt } from '../core/distance.js';
import { G, H, N, W } from '../core/grid.js';
import { MinHeap } from '../core/heap.js';
import { mainAisle } from '../plan/rules.js';

const STEPS = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, 1.414],
  [1, -1, 1.414],
  [-1, 1, 1.414],
  [-1, -1, 1.414],
];

/** Punto, nella Rettangolare, oltre l'apertura verso la Saletta. */
export const SALETTA_TARGET = [1010, 295];

/**
 * Percorso più economico da starts a (tx, ty) passando dove c'è almeno la
 * larghezza della corsia. lean > 0 spinge il percorso lontano dai muri.
 * Segna le celle del percorso in path.
 */
export function route(d, need, starts, tx, ty, lean, path) {
  const cost = new Float64Array(N).fill(Infinity);
  const prev = new Int32Array(N).fill(-1);
  const heap = new MinHeap();
  for (const c of starts) {
    if (d[c] >= need) {
      cost[c] = 0;
      heap.push(0, c);
    }
  }
  const target = Math.round(ty / G) * W + Math.round(tx / G);
  while (heap.size) {
    const [cc, c] = heap.pop();
    if (cc > cost[c]) continue;
    if (c === target) break;
    const x = c % W;
    const y = (c - x) / W;
    for (const [dx, dy, w] of STEPS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const n = ny * W + nx;
      if (d[n] < need) continue;
      const nc = cc + w * (1 + lean * Math.max(0, 1 - (Math.sqrt(d[n]) * G) / 260));
      if (nc < cost[n]) {
        cost[n] = nc;
        prev[n] = c;
        heap.push(nc, n);
      }
    }
  }
  if (cost[target] < Infinity) for (let c = target; c >= 0; c = prev[c]) path[c] = 1;
  for (const c of starts) path[c] = 1;
}

/** Celle riservate alle corsie, larghe quanto la corsia principale (più un margine). */
export function reserveAisles(env, lean) {
  const { p, floor } = env;
  const blocked = new Uint8Array(N);
  for (let c = 0; c < N; c++) blocked[c] = floor.free[c] ? 0 : 1;
  const width = mainAisle(p);
  const d = edt(blocked);
  const need = (width / 2 / G) ** 2;
  const path = new Uint8Array(N);
  route(d, need, floor.seeds[0], ...SALETTA_TARGET, lean, path);
  for (const c of floor.seeds[1]) path[c] = 1;
  const pd = edt(path);
  const reserved = new Uint8Array(N);
  const within = ((width / 2 + 6) / G) ** 2;
  for (let c = 0; c < N; c++) reserved[c] = pd[c] < within ? 1 : 0;
  return reserved;
}
