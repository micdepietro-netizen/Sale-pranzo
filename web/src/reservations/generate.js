// Prenotazioni di esempio, sempre uguali a parità di seme.
import { hhmm, toMinutes } from '../core/format.js';
import { durationFor } from './model.js';

export const NAMES = [
  'Rossi',
  'Bianchi',
  'Ferrari',
  'Esposito',
  'Romano',
  'Colombo',
  'Ricci',
  'Marino',
  'Greco',
  'Bruno',
  'Gallo',
  'Conti',
  'De Luca',
  'Mancini',
  'Costa',
  'Giordano',
  'Rizzo',
  'Lombardi',
  'Moretti',
  'Barbieri',
  'Fontana',
  'Santoro',
  'Mariani',
  'Rinaldi',
  'Caruso',
  'Ferrara',
  'Galli',
  'Martini',
  'Leone',
  'Longo',
];

/** Generatore pseudo-casuale con seme (mulberry32). */
export function seeded(seed) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Genera gen.n prenotazioni. gen.m sono i pesi di coppie, 3-4, 5-8 e 9-16
 * persone; gen.mode "turni" mette gli arrivi intorno alle 19:30 e alle 21:30.
 */
export function generateReservations(gen, nextId) {
  const rnd = seeded(gen.seed);
  const m = gen.m.map((v) => +v || 0);
  const total = m.reduce((s, v) => s + v, 0) || 1;
  const out = [];
  for (let i = 0; i < gen.n; i++) {
    const u = rnd() * total;
    let p;
    if (u < m[0]) p = 2;
    else if (u < m[0] + m[1]) p = rnd() < 0.35 ? 3 : 4;
    else if (u < m[0] + m[1] + m[2]) p = 5 + Math.floor(rnd() * 4);
    else p = 9 + Math.floor(rnd() * 8);
    let t;
    if (gen.mode === 'turni') {
      const base = rnd() < 0.5 ? toMinutes('19:30') : toMinutes('21:30');
      t = base + Math.round((((rnd() + rnd()) / 2 - 0.5) * 60) / 15) * 15;
    } else t = toMinutes('19:15') + Math.floor(rnd() * 12) * 15;
    const name = NAMES[i % NAMES.length] + (i >= NAMES.length ? ' ' + (1 + Math.floor(i / NAMES.length)) : '');
    out.push({
      id: nextId(),
      n: name,
      t: hhmm(t),
      p,
      d: Math.round((durationFor(p) * (0.8 + 0.3 * rnd())) / 5) * 5,
      r: '',
    });
  }
  return out.sort((x, y) => x.t.localeCompare(y.t));
}
