// The moves of one set-up, said the way a waiter does them. Each module is one
// small table; the sentences are in Italian because they are shown to people.
import { MODULE } from '../tables/shape.js';

/** A shift under this is said to be a small one. */
const LITTLE = MODULE / 2;

const WHERE = ['in fondo', 'davanti', 'accanto'];
// The same when there is no other table to name.
const WITHIN = ['in fondo', 'davanti agli altri', "accanto all'altro"];

const has = (placed, x, y) => placed.some(([a, b]) => a === x && b === y);

/**
 * Where a module put at `to` goes, seen from those already in place, as an
 * index of WHERE: at the end of a line of them, in front of one, or beside a
 * single one. -1 when it touches none.
 */
function relation([x, y], placed) {
  const found = [
    [MODULE, 0],
    [-MODULE, 0],
    [0, MODULE],
    [0, -MODULE],
  ].flatMap(([dx, dy]) => {
    const [nx, ny] = [x + dx, y + dy];
    if (!has(placed, nx, ny)) return [];
    if (has(placed, nx + dx, ny + dy)) return [0];
    return has(placed, nx + dy, ny + dx) || has(placed, nx - dy, ny - dx) ? [1] : [2];
  });
  return found.length ? Math.min(...found) : -1;
}

function sentence(move, where) {
  const { from, to, source, dest, single, stays } = move;
  const little = Math.hypot(to[0] - from[0], to[1] - from[1]) < LITTLE;
  const what = single ? `il tavolo ${source}` : `un tavolo di ${source}`;
  if (where >= 0) {
    const at = source === dest ? WITHIN[where] : `${WHERE[where]} a ${dest}`;
    return little ? `Sposta di poco ${what}, ${at}.` : `Porta ${what} ${at}.`;
  }
  if (little) return `Sposta di poco ${what}.`;
  if (source === dest) return `Porta ${what} al suo nuovo posto.`;
  if (stays) return `Allontana un tavolo da ${source}: diventa ${dest}.`;
  return `Porta ${what} al suo nuovo posto: diventa ${dest}.`;
}

/**
 * Numbers the moves of a set-up in the order to do them, each with its sentence.
 * @param {{from:number[],to:number[],source:string,dest:string,single:boolean,
 *   stays:boolean,placed:number[][]}[]} moves source and dest are the names of
 *   the tables left and reached; single: the source is one module; stays: a
 *   table of that name still stands after; placed: the modules of the table
 *   reached that do not move, one list shared by the moves to it
 * @returns {{n:number,from:number[],to:number[],text:string}[]}
 */
export function numbered(moves) {
  // Those within one table first, then whatever goes against something in place.
  const todo = [...moves].sort((a, b) => (a.source !== a.dest) - (b.source !== b.dest));
  const done = new Map();
  const out = [];
  while (todo.length) {
    const next = todo.findIndex((m) => relation(m.to, done.get(m.placed) ?? m.placed) >= 0);
    const [move] = todo.splice(Math.max(next, 0), 1);
    const placed = done.get(move.placed) ?? move.placed;
    const text = sentence(move, relation(move.to, placed));
    done.set(move.placed, [...placed, move.to]);
    out.push({ n: out.length + 1, from: move.from, to: move.to, text });
  }
  return out;
}
