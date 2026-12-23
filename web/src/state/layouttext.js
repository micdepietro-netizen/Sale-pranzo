// La pianta come testo, per copiarla da un dispositivo all'altro.
import { G, H, W } from '../core/grid.js';

const SHAPES = ['I', 'L', 'U'];
const inside = (n, most) => typeof n === 'number' && n >= 0 && n <= most;
/** A table: its place inside the plan, and a known shape if it says one. */
const isTable = (v) =>
  Array.isArray(v) && inside(v[0], W * G) && inside(v[1], H * G) && (v[6] === undefined || SHAPES.includes(v[6]));

/** Testo della pianta: un array per tavolo. */
export function layoutToText(tables) {
  return JSON.stringify(
    tables.map((t) => [
      t.x,
      t.y,
      t.k,
      t.rot || 0,
      t.h[0],
      t.h[1],
      t.sh || 'I',
      t.a || 0,
      t.mir || 0,
      t.in === 0 ? 0 : 1,
    ]),
  );
}

/** Tavoli dal testo; lancia un errore se il testo non è valido. */
export function layoutFromText(text) {
  const a = JSON.parse(text);
  if (!Array.isArray(a) || !a.every(isTable)) throw new Error('not a layout');
  return a.map((v) => ({
    x: Math.round(v[0] / 5) * 5,
    y: Math.round(v[1] / 5) * 5,
    k: Math.min(14, Math.max(1, +v[2] || 1)),
    rot: (+v[3] || 0) % 4,
    h: [+!!+v[4], +!!+v[5]],
    sh: v[6] ?? 'I',
    a: Math.min(10, Math.max(0, +v[7] || 0)),
    mir: +!!+v[8],
    in: v[9] === 0 ? 0 : 1,
    p: null,
  }));
}
