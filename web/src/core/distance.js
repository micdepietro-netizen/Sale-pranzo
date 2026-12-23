// Distanze e raggiungibilità sulla griglia.
import { H, N, W } from './grid.js';

const INF = 1e20;
const M = Math.max(W, H);
const f = new Float64Array(M);
const d = new Float64Array(M);
const v = new Int32Array(M);
const z = new Float64Array(M + 1);

// Trasformata di distanza in una dimensione (Felzenszwalb e Huttenlocher).
function dt1(n) {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s;
    for (;;) {
      const p = v[k];
      s = (f[q] + q * q - (f[p] + p * p)) / (2 * q - 2 * p);
      if (s <= z[k] && k > 0) k--;
      else break;
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    d[q] = (q - v[k]) ** 2 + f[v[k]];
  }
}

/** Quadrato della distanza (in celle) di ogni cella dalla cella bloccata più vicina. */
export function edt(block) {
  const o = new Float64Array(N);
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) f[y] = block[y * W + x] ? 0 : INF;
    dt1(H);
    for (let y = 0; y < H; y++) o[y * W + x] = d[y];
  }
  for (let y = 0; y < H; y++) {
    const b = y * W;
    for (let x = 0; x < W; x++) f[x] = o[b + x];
    dt1(W);
    for (let x = 0; x < W; x++) o[b + x] = d[x];
  }
  return o;
}

/** Celle raggiungibili dalle celle di partenza passando solo da celle con pass[c] acceso. */
export function flood(pass, starts) {
  const m = new Uint8Array(N);
  const q = new Int32Array(N);
  let h = 0;
  let t = 0;
  const add = (c) => {
    if (pass[c] && !m[c]) {
      m[c] = 1;
      q[t++] = c;
    }
  };
  for (const list of starts) for (const c of list) add(c);
  while (h < t) {
    const c = q[h++];
    const x = c % W;
    if (x > 0) add(c - 1);
    if (x < W - 1) add(c + 1);
    if (c >= W) add(c - W);
    if (c < N - W) add(c + W);
  }
  return m;
}
