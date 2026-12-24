// Forma di un tavolo composto da moduli 80 × 80: in linea (I), a L o a U,
// ruotato e specchiato, con i bordi su cui si possono mettere le sedie.
import { inter } from '../core/geometry.js';

/** Lato di un modulo, in centimetri. */
export const MODULE = 80;

const DIRS = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

const cache = new Map();

/**
 * @typedef {object} Shape
 * @property {number[][]} c   moduli come [colonna, riga]; i primi k sono il lato lungo
 * @property {number} w       larghezza in moduli
 * @property {number} h       altezza in moduli
 * @property {{i:number,j:number,d:number,head:number,inner:boolean}[]} edges bordi liberi
 * @property {number} k       moduli del lato lungo
 * @property {number} a       moduli di ogni braccio
 * @property {number} n       moduli in tutto
 */

/** Forma del tavolo. Il risultato è condiviso tra tavoli uguali: non va modificato. */
export function shape(t) {
  const sh = t.sh || 'I';
  const k = Math.max(sh === 'U' ? 2 : 1, t.k);
  const a = sh === 'I' ? 0 : Math.max(1, t.a || 1);
  const key = [sh, k, a, t.rot || 0, t.mir ? 1 : 0].join();
  const hit = cache.get(key);
  if (hit) return hit;

  let c = [];
  for (let i = 0; i < k; i++) c.push([i, 0]);
  if (sh === 'L') for (let j = 1; j <= a; j++) c.push([k - 1, j]);
  if (sh === 'U') {
    for (let j = 1; j <= a; j++) c.push([0, j]);
    for (let j = 1; j <= a; j++) c.push([k - 1, j]);
  }
  if (t.mir) c = c.map(([i, j]) => [-i, j]);
  for (let r = 0; r < (t.rot || 0); r++) c = c.map(([i, j]) => [-j, i]);
  const mi = Math.min(...c.map((q) => q[0]));
  const mj = Math.min(...c.map((q) => q[1]));
  c = c.map(([i, j]) => [i - mi, j - mj]);
  const w = Math.max(...c.map((q) => q[0])) + 1;
  const h = Math.max(...c.map((q) => q[1])) + 1;
  const set = new Set(c.map((q) => q.join(',')));
  const has = (i, j) => set.has(i + ',' + j);

  // Le estremità: moduli con un solo vicino. Il bordo opposto al vicino è il capotavola.
  const ends = [];
  c.forEach(([i, j], n) => {
    const nb = DIRS.map(([dx, dy], d) => (has(i + dx, j + dy) ? d : -1)).filter((d) => d >= 0);
    if (nb.length === 1) ends.push([n, (nb[0] + 2) % 4]);
  });
  if (c.length === 1) {
    const r = (t.rot || 0) % 2;
    ends.push([0, r ? 0 : 3], [0, r ? 2 : 1]);
  }
  const edges = [];
  c.forEach(([i, j], n) =>
    DIRS.forEach(([dx, dy], d) => {
      const ni = i + dx;
      const nj = j + dy;
      if (has(ni, nj)) return;
      const head = ends.findIndex((e) => e[0] === n && e[1] === d);
      edges.push({ i, j, d, head, inner: head < 0 && ni >= 0 && nj >= 0 && ni < w && nj < h });
    }),
  );
  const s = { c, w, h, edges, k, a, n: c.length };
  cache.set(key, s);
  return s;
}

/** Larghezza del tavolo in centimetri. */
export const widthOf = (t) => shape(t).w * MODULE;
/** Altezza del tavolo in centimetri. */
export const heightOf = (t) => shape(t).h * MODULE;
/** Where a table is and how it is made, group and times apart: equal keys, same table. */
export const placeKey = (t) => JSON.stringify([t.x, t.y, t.sh, t.k, t.a, t.rot || 0, t.mir ? 1 : 0, t.h, t.in]);
/** Rettangolo che contiene il tavolo. */
export const rectOf = (t) => [t.x, t.y, widthOf(t), heightOf(t)];
/** Rettangoli dei moduli. */
export const modulesOf = (t) => shape(t).c.map(([i, j]) => [t.x + MODULE * i, t.y + MODULE * j, MODULE, MODULE]);

/**
 * Zone delle sedie previste dal tavolo, profonde chair centimetri, senza
 * tener conto di muri e altri tavoli. I capotavola spenti e, con in=0, il
 * lato interno di L e U restano senza sedie; due sedie che si contendono
 * l'angolo interno diventano una.
 */
export function chairZones(t, chair) {
  const s = shape(t);
  const out = [];
  // A chair no deeper than a module stays in the cell next to its edge: that cell
  // has no module, and outside the rectangle of the table it has no other chair.
  const near = typeof chair === 'number' && chair >= 0 && chair <= MODULE;
  const ms = near ? null : modulesOf(t);
  for (const e of s.edges) {
    if (e.head >= 0 && !t.h[e.head]) continue;
    if (e.inner && t.in === 0) continue;
    const x = t.x + MODULE * e.i;
    const y = t.y + MODULE * e.j;
    const z =
      e.d === 0
        ? [x, y - chair, MODULE, chair, 0]
        : e.d === 1
          ? [x + MODULE, y, chair, MODULE, 1]
          : e.d === 2
            ? [x, y + MODULE, MODULE, chair, 2]
            : [x - chair, y, chair, MODULE, 3];
    if (ms?.some((m) => inter(z, m) > 0)) continue;
    const i = e.i + DIRS[e.d][0];
    const j = e.j + DIRS[e.d][1];
    if ((!near || (i >= 0 && j >= 0 && i < s.w && j < s.h)) && out.some((o) => inter(z, o) > 0)) continue;
    out.push(z);
  }
  return out;
}

/** Un tavolo singolo 80 × 80 con quattro sedie. */
export function newTable() {
  return { x: 0, y: 0, sh: 'I', k: 1, a: 0, rot: 0, mir: 0, h: [1, 1], in: 1, p: null };
}
