// Le tre sale come misurate in sala, in centimetri, con muri, pilastri,
// porte e ingressi.
import { decimal } from '../core/format.js';

const mq = (r) => decimal((r.w * r.h) / 1e4, 2);

/** Le sale. k è la sigla usata nelle prenotazioni e nei nomi dei tavoli. */
export const ROOMS = [
  { k: 'S', name: 'Saletta', x: 75, y: 75, w: 892, h: 440, lab: [75, 30, 'start'] },
  { k: 'R', name: 'Rettangolare', x: 997, y: 75, w: 1346, h: 565, lab: [997, 30, 'start'] },
  { k: 'Q', name: 'Quadrata', x: 1457, y: 640, w: 886, h: 921, lab: [1417, 1550, 'end'] },
].map((r) => Object.freeze({ ...r, mq: mq(r) }));

export const SALETTA = 0;
export const RETTANGOLARE = 1;
export const QUADRATA = 2;

/** Apertura tra Saletta e Rettangolare. */
export const LINKS = [[967, 157, 30, 275]];

/** Muri interni, pilastri e colonnine. */
export const OBSTACLES = [
  [997, 575, 262, 65],
  [1349, 607, 120, 33],
  [1472, 570, 28, 70],
  [1887, 570, 28, 70],
  [1457, 640, 150, 36],
  [1844, 640, 101, 36],
  [2182, 640, 161, 36],
  [1457, 640, 51.5, 51.5],
  [2291.5, 640, 51.5, 51.5],
  [1457, 1509.5, 51.5, 51.5],
  [2291.5, 1509.5, 51.5, 51.5],
];

/** Le due porte tra Rettangolare e Quadrata, chiuse salvo per le feste. */
export const RQ_DOORS = [
  [1607, 628, 237, 24],
  [1945, 628, 237, 24],
];

/** Fascia della Rettangolare verso i pilastri: lì le sedie possono stare attaccate al muro. */
export const NO_PASSAGE_BEHIND = [1349, 555, 994, 100];

/**
 * Ingressi dei clienti. apron è lo spazio fuori dalla porta, seed la zona da
 * cui si parte per controllare i passaggi, reach le sale servite.
 */
export const ENTRANCES = [
  {
    name: 'Rettangolare',
    apron: [1259, 640, 90, 160],
    seed: [1259, 690, 90, 20],
    gap: [1259, 630, 90, 45],
    lab: [1235, 760, 'end'],
    arrow: 'M1304 745 v-50 m-18 18 l18 -18 l18 18',
    reach: [SALETTA, RETTANGOLARE],
  },
  {
    name: 'Quadrata',
    apron: [1297, 945, 160, 270],
    seed: [1347, 945, 20, 270],
    gap: [1422, 945, 45, 270],
    lab: [1287, 1060, 'end'],
    arrow: 'M1307 1080 h50 m-18 -18 l18 18 l-18 18',
    reach: [QUADRATA],
  },
];

/** Aperture nei muri disegnate come pavimento. */
export const OPENINGS = [
  [962, 157, 40, 275],
  [1607, 610, 237, 60],
  [1945, 610, 237, 60],
];

/** Indice della sala con quella sigla, o -1. */
export function roomIndex(key) {
  return ROOMS.findIndex((r) => r.k === key);
}

/** Indice della sala che contiene il punto, o -1. Con merge un punto nell'apertura conta come Rettangolare. */
export function roomAt(cx, cy, merge) {
  const r = ROOMS.findIndex((R) => cx >= R.x && cx < R.x + R.w && cy >= R.y && cy < R.y + R.h);
  if (r < 0 && merge && LINKS.some((L) => cx >= L[0] && cx < L[0] + L[2] && cy >= L[1] && cy < L[1] + L[3])) {
    return RETTANGOLARE;
  }
  return r;
}
