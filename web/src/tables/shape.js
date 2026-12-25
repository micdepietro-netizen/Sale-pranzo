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
const sideCache = new Map();

/** The modules before mirror and rotation: the long side first. */
function cellsOf(sh, k, a) {
  const c = [];
  for (let i = 0; i < k; i++) c.push([i, 0]);
  if (sh === 'L') for (let j = 1; j <= a; j++) c.push([k - 1, j]);
  if (sh === 'U') {
    for (let j = 1; j <= a; j++) c.push([0, j]);
    for (let j = 1; j <= a; j++) c.push([k - 1, j]);
  }
  return c;
}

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

  let c = cellsOf(sh, k, a);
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

/** The straight runs of the outline, clockwise from the top left corner, in modules. */
function outlineRuns(cells) {
  const has = new Set(cells.map((q) => q.join()));
  const steps = new Map();
  for (const [i, j] of cells) {
    const corners = [
      [i, j],
      [i + 1, j],
      [i + 1, j + 1],
      [i, j + 1],
    ];
    DIRS.forEach(([dx, dy], d) => {
      if (has.has([i + dx, j + dy].join())) return;
      steps.set(corners[d].join(), { from: corners[d], to: corners[(d + 1) % 4], d });
    });
  }
  const runs = [];
  let at = '0,0';
  for (let n = steps.size; n > 0; n--) {
    const { from, to, d } = steps.get(at);
    if (runs.at(-1)?.d === d) runs.at(-1).to = to;
    else runs.push({ from, to, d });
    at = to.join();
  }
  return runs;
}

/**
 * @typedef {object} Side
 * @property {number[]} from  its left or top end, [x, y] in cm from the top left corner of the table
 * @property {number[]} to    the other end
 * @property {number} d       where it faces, as in edges
 * @property {number} length  in cm
 * @property {number} head    index in t.h, -1 when it is not a head
 */

/**
 * The sides of the table as it stands, in the order of the shape before mirror
 * and rotation, so that each keeps its place in the list when the table is
 * turned. I: the long one on top at rot 0, the one below, the left head, the
 * right one. L and U: clockwise from the long outer side. The result is shared:
 * do not change it.
 * @returns {Side[]}
 */
export function sidesOf(t) {
  const s = shape(t);
  const sh = t.sh || 'I';
  // The quarter turns shape() makes, also from a value that is not one of the four.
  const rot = Math.max(0, Math.ceil(t.rot || 0));
  const key = [sh, s.k, s.a, rot, t.mir ? 1 : 0].join();
  const hit = sideCache.get(key);
  if (hit) return hit;

  let runs = outlineRuns(cellsOf(sh, s.k, s.a));
  if (sh === 'I') runs = [runs[0], runs[2], runs[3], runs[1]];
  const turn = ([x, y]) => {
    let at = [t.mir ? -x : x, y];
    for (let r = 0; r < rot; r++) at = [-at[1], at[0]];
    return at;
  };
  const turned = runs.map(({ from, to, d }) => ({
    ends: [turn(from), turn(to)],
    d: ((t.mir && d % 2 ? 4 - d : d) + rot) % 4,
  }));
  const least = [0, 1].map((n) => Math.min(...turned.flatMap((r) => r.ends.map((q) => q[n]))));
  const out = turned.map(({ ends, d }) => {
    const [from, to] = ends
      .map((q) => [MODULE * (q[0] - least[0]), MODULE * (q[1] - least[1])])
      .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const side = { from, to, d, length: to[0] - from[0] + to[1] - from[1], head: -1 };
    const head = s.edges.find((e) => e.head >= 0 && onSide(side, edgeMiddle(e), e.d));
    if (head) side.head = head.head;
    return side;
  });
  sideCache.set(key, out);
  return out;
}

const edgeMiddle = ({ i, j, d }) => [MODULE * (i + 0.5 + DIRS[d][0] / 2), MODULE * (j + 0.5 + DIRS[d][1] / 2)];

/** Whether the point, on an edge that faces d, lies on the side. */
function onSide(side, [x, y], d) {
  if (side.d !== d) return false;
  const across = d % 2 ? 0 : 1;
  const along = 1 - across;
  const at = [x, y];
  return Math.abs(at[across] - side.from[across]) < 0.5 && at[along] > side.from[along] && at[along] < side.to[along];
}

/** The index in sidesOf(t) of the side a chair zone sits on. */
export function sideOfZone(t, [x, y, w, h, d]) {
  // The middle of the edge of the zone that looks at the table.
  const at = [d === 1 ? x : d === 3 ? x + w : x + w / 2, d === 2 ? y : d === 0 ? y + h : y + h / 2];
  return sidesOf(t).findIndex((side) => onSide(side, [at[0] - t.x, at[1] - t.y], d));
}

/**
 * n chair zones on the stretches of a side, [from, to] in cm from its `from`
 * end: shared among them by their length, the largest remainders first, and
 * even within each. The sixth element marks a chosen seat.
 */
export function seatZones(t, { from, d, length }, n, chair, stretches = [[0, length]]) {
  const total = stretches.reduce((s, [a, b]) => s + b - a, 0);
  if (!total) return [];
  const shares = stretches.map(([a, b]) => Math.floor((n * (b - a)) / total));
  const left = n - shares.reduce((s, x) => s + x, 0);
  stretches
    .map(([a, b], i) => ({ i, rest: (n * (b - a)) % total }))
    .sort((p, q) => q.rest - p.rest || p.i - q.i)
    .slice(0, left)
    .forEach(({ i }) => shares[i]++);
  const x = t.x + from[0];
  const y = t.y + from[1];
  return stretches.flatMap(([a, b], k) => {
    const step = (b - a) / shares[k];
    return Array.from({ length: shares[k] }, (_, i) =>
      d % 2
        ? [d === 1 ? x : x - chair, y + a + i * step, chair, step, d, 1]
        : [x + a + i * step, d === 2 ? y : y - chair, step, chair, d, 1],
    );
  });
}

/** The number chosen for each side of a manual table, null or missing where nobody chose. */
const chosenOf = (t) => (t.manual ? t.sides : undefined);

/** Larghezza del tavolo in centimetri. */
export const widthOf = (t) => shape(t).w * MODULE;
/** Altezza del tavolo in centimetri. */
export const heightOf = (t) => shape(t).h * MODULE;
/** Where a table is and how it is made, group and times apart: equal keys, same table. */
export const placeKey = (t) => JSON.stringify([t.x, t.y, t.sh, t.k, t.a, t.rot || 0, t.mir ? 1 : 0, t.h, t.in]);
/** The seats chosen by hand, as text: empty for a normal table. */
export const seatsKey = (t) => (t.manual ? JSON.stringify(t.sides) : '');
/** As placeKey, but other seats make another key: for what is counted or drawn. */
export const formKey = (t) => placeKey(t) + seatsKey(t);
/** Rettangolo che contiene il tavolo. */
export const rectOf = (t) => [t.x, t.y, widthOf(t), heightOf(t)];
/** Rettangoli dei moduli. */
export const modulesOf = (t) => shape(t).c.map(([i, j]) => [t.x + MODULE * i, t.y + MODULE * j, MODULE, MODULE]);

/**
 * Zone delle sedie previste dal tavolo, profonde chair centimetri, senza
 * tener conto di muri e altri tavoli. I capotavola spenti e, con in=0, il
 * lato interno di L e U restano senza sedie; due sedie che si contendono
 * l'angolo interno diventano una.
 * On a manual table a side with a number has exactly that many zones, whatever
 * h and in say; the other sides keep the zones of the normal table. Nothing is
 * known here of the room: geometry() puts the chosen seats where there is room.
 */
export function chairZones(t, chair) {
  const s = shape(t);
  const out = [];
  const ms = modulesOf(t);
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
    if (ms.some((m) => inter(z, m) > 0) || out.some((o) => inter(z, o) > 0)) continue;
    out.push(z);
  }
  const chosen = chosenOf(t);
  if (!chosen) return out;
  const free = (i) => chosen[i] == null;
  return [
    ...out.filter((z) => free(sideOfZone(t, z))),
    ...sidesOf(t).flatMap((side, i) => (free(i) ? [] : seatZones(t, side, chosen[i], chair))),
  ];
}

/** Un tavolo singolo 80 × 80 con quattro sedie. */
export function newTable() {
  return { x: 0, y: 0, sh: 'I', k: 1, a: 0, rot: 0, mir: 0, h: [1, 1], in: 1, p: null };
}
