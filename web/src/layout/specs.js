// Scelta del tavolo per un gruppo: forma, moduli e capotavola.
import { chairZones, shape } from '../tables/shape.js';

const cache = new Map();

/** Confronto lessicografico tra punteggi. */
export function lexLess(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return false;
}

/** Divide p persone in n tavoli il più uguali possibile. */
export function split(p, n) {
  return Array.from({ length: n }, (_, k) => Math.floor(p / n) + (k < p % n ? 1 : 0));
}

/**
 * Tavoli adatti a r.p persone, dal migliore: meno moduli, meno posti vuoti.
 * r.sh: A automatica, I in linea, L, U. r.cap: si, no o vuoto (come comfort).
 */
export function tableSpecs(r, { chair, comfort }) {
  const people = +r.p;
  const sh = r.sh || 'A';
  const cap = r.cap || (comfort === 'comodo' ? 'no' : 'auto');
  const key = [people, sh, cap, chair].join();
  const hit = cache.get(key);
  if (hit) return hit;
  const heads =
    cap === 'si'
      ? [[1, 1]]
      : cap === 'no'
        ? [[0, 0]]
        : [
            [0, 0],
            [1, 0],
            [1, 1],
          ];
  const best = (form, limit) => {
    const all = [];
    for (let k = form === 'U' ? 2 : 1; k <= 14; k++) {
      for (const a of form === 'I' ? [0] : [1, 2, 3, 4, 5, 6, 7, 8]) {
        for (const h of heads) {
          const t = { x: 0, y: 0, sh: form, k, a, rot: 0, mir: 0, h, in: 1 };
          const n = chairZones(t, chair).length;
          if (n < people) continue;
          all.push({ sc: [shape(t).n, n - people, h[0] + h[1], form === 'U' ? Math.abs(k - a - 1) : -k], t });
        }
      }
    }
    all.sort((x, y) => (lexLess(x.sc, y.sc) ? -1 : lexLess(y.sc, x.sc) ? 1 : 0));
    return all.slice(0, limit);
  };
  const all = sh === 'A' ? [...best('I', 5), ...best('L', 4), ...best('U', 3)] : best(sh, 10);
  if (sh === 'A') {
    const rank = { I: 0, L: 1, U: 2 };
    all.sort((x, y) => x.sc[0] - y.sc[0] || x.sc[1] - y.sc[1] || rank[x.t.sh] - rank[y.t.sh]);
  }
  const out = all.map(({ t }) => ({ sh: t.sh, k: t.k, a: t.a, h: [...t.h], in: 1 }));
  const result = out.length ? out : [{ sh: 'I', k: Math.ceil(people / 2), a: 0, h: [0, 0], in: 1 }];
  cache.set(key, result);
  return result;
}

/** Rotazioni e specchiature da provare per una forma, come [rot, mir]. */
export function orientations(spec) {
  if (spec.sh === 'I')
    return spec.k > 1
      ? [
          [0, 0],
          [1, 0],
        ]
      : [[0, 0]];
  if (spec.sh === 'L')
    return [
      [0, 0],
      [1, 0],
      [2, 0],
      [3, 0],
      [0, 1],
      [1, 1],
      [2, 1],
      [3, 1],
    ];
  return [
    [0, 0],
    [1, 0],
    [2, 0],
    [3, 0],
  ];
}
