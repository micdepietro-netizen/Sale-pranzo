// Griglia di celle da 5 cm su cui si calcolano spazi e passaggi.

/** Lato di una cella, in centimetri. */
export const G = 5;
/** Celle in orizzontale e in verticale. */
export const W = 480;
export const H = 320;
/** Numero totale di celle. */
export const N = W * H;

/** Chiama fn per ogni cella il cui centro cade nel rettangolo. */
export function cells(r, fn) {
  const i0 = Math.max(0, Math.round(r[0] / G));
  const i1 = Math.min(W, Math.round((r[0] + r[2]) / G));
  const j0 = Math.max(0, Math.round(r[1] / G));
  const j1 = Math.min(H, Math.round((r[1] + r[3]) / G));
  for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) fn(j * W + i);
}

/** Somme cumulate di una maschera, per contare le celle accese in un rettangolo in tempo costante. */
export function prefix(mask) {
  const P = new Int32Array((W + 1) * (H + 1));
  for (let j = 0; j < H; j++) {
    let s = 0;
    for (let i = 0; i < W; i++) {
      s += mask[j * W + i] ? 1 : 0;
      P[(j + 1) * (W + 1) + i + 1] = P[j * (W + 1) + i + 1] + s;
    }
  }
  return P;
}

/** Celle accese nel rettangolo (x, y, w, h); un rettangolo fuori dalla griglia conta come pieno. */
export function sumXYWH(P, x, y, w, h) {
  const i0 = Math.round(x / G);
  const i1 = Math.round((x + w) / G);
  const j0 = Math.round(y / G);
  const j1 = Math.round((y + h) / G);
  if (i0 < 0 || j0 < 0 || i1 > W || j1 > H) return 1e9;
  return P[j1 * (W + 1) + i1] - P[j0 * (W + 1) + i1] - P[j1 * (W + 1) + i0] + P[j0 * (W + 1) + i0];
}

/** Come sumXYWH, con il rettangolo come array [x, y, w, h]. */
export function sumR(P, r) {
  return sumXYWH(P, r[0], r[1], r[2], r[3]);
}
