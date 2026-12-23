// Il pavimento su griglia: dove si può camminare, a quale sala appartiene
// ogni cella e dove partono i controlli dagli ingressi.
import { N, cells, prefix } from '../core/grid.js';
import { ENTRANCES, LINKS, OBSTACLES, ROOMS, RQ_DOORS } from './rooms.js';

/**
 * @typedef {object} Floor
 * @property {Uint8Array} free       celle percorribili
 * @property {Int8Array} room        sala di ogni cella, -1 fuori
 * @property {number[][]} seeds      celle di partenza di ogni ingresso
 * @property {Uint8Array[]} notRoom  per sala: celle che non le appartengono
 * @property {Int32Array[]} notRoomP le stesse, come somme cumulate
 */

/** Costruisce il pavimento per porte aperte o chiuse e Saletta unita o no. */
export function buildFloor({ doors, merge }) {
  const free = new Uint8Array(N);
  const room = new Int8Array(N).fill(-1);
  ROOMS.forEach((R, k) =>
    cells([R.x, R.y, R.w, R.h], (c) => {
      free[c] = 1;
      room[c] = k;
    }),
  );
  LINKS.forEach((r) => cells(r, (c) => (free[c] = 1)));
  ENTRANCES.forEach((d) => cells(d.apron, (c) => (free[c] = 1)));
  OBSTACLES.concat(doors ? [] : RQ_DOORS).forEach((r) =>
    cells(r, (c) => {
      free[c] = 0;
      room[c] = -1;
    }),
  );
  const seeds = ENTRANCES.map((d) => {
    const a = [];
    cells(d.seed, (c) => a.push(c));
    return a;
  });
  const link = new Uint8Array(N);
  LINKS.forEach((r) => cells(r, (c) => (link[c] = 1)));
  const notRoom = ROOMS.map((_, k) => {
    const m = new Uint8Array(N);
    const ks = merge && k < 2 ? [0, 1] : [k];
    for (let c = 0; c < N; c++) m[c] = ks.includes(room[c]) || (merge && k < 2 && link[c]) ? 0 : 1;
    return m;
  });
  return { free, room, seeds, notRoom, notRoomP: notRoom.map(prefix) };
}

/** Celle coperte dalle zone da lasciare libere. */
export function zoneMask(zones) {
  const m = new Uint8Array(N);
  (zones || []).forEach((z) => cells(z, (c) => (m[c] = 1)));
  return m;
}
