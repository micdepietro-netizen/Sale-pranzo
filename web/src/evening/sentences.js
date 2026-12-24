// The moves of one set-up, said the way a waiter does them. Each module is one
// small table; the sentences are in Italian because they are shown to people.
import { MODULE } from '../tables/shape.js';

/** A shift under this is said to be a small one. */
const LITTLE = MODULE / 2;

const WHERE = ['in fondo', 'davanti', 'accanto'];
// The same when there is no other table to name, for one table and for more.
const WITHIN = [
  ['in fondo', 'in fondo'],
  ['davanti agli altri', 'davanti agli altri'],
  ["accanto all'altro", 'accanto agli altri'],
];

const has = (placed, x, y) => placed.some(([a, b]) => a === x && b === y);

const overlap = ([a, b], [x, y]) => Math.abs(a - x) < MODULE && Math.abs(b - y) < MODULE;

const little = ({ from, to }) => Math.hypot(to[0] - from[0], to[1] - from[1]) < LITTLE;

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

/** The sentence of a step: equal moves, from one table to another. */
function sentence({ source, dest, single, stays, fresh, small, where, moves }) {
  const n = moves.length;
  const many = n > 1;
  const one = single ? `il tavolo ${source}` : `un tavolo di ${source}`;
  const what = many ? `${n} tavoli di ${source}` : one;
  const becomes = `${many ? 'diventano' : 'diventa'} ${dest}`;
  if (where >= 0) {
    const at = source === dest ? WITHIN[where][+many] : `${WHERE[where]} a ${dest}`;
    return small ? `Sposta di poco ${what}, ${at}.` : `Porta ${what} ${at}.`;
  }
  // A new name is said by the first sentence that concerns it.
  if (small) return fresh ? `Sposta di poco ${what}: ${becomes}.` : `Sposta di poco ${what}.`;
  const there = `Porta ${what} al ${many ? 'loro' : 'suo'} nuovo posto`;
  if (source === dest) return `${there}.`;
  if (stays && !single) return `Allontana ${many ? `${n} tavoli` : 'un tavolo'} da ${source}: ${becomes}.`;
  return `${there}: ${becomes}.`;
}

/** Whether `move` can be said together with those of `step`. */
function joins(step, move, placed) {
  if (move.placed !== step.placed || move.source !== step.source || little(move) !== step.small) return false;
  const where = relation(move.to, step.base);
  return where === step.where || (where === -1 && relation(move.to, placed) >= 0);
}

/**
 * The steps of a set-up, in an order that can be done: each time a table whose
 * place no table still to be moved covers, and among those one that goes
 * against something in place. Equal moves one after the other are one step.
 * @param {{from:number[],to:number[],source:string,dest:string,single:boolean,
 *   stays:boolean,fresh?:boolean,placed:number[][]}[]} moves source and dest are
 *   the names of the tables left and reached; single: the source is one module;
 *   stays: a table of that name still stands after; fresh: no table had the name
 *   of dest before; placed: the modules of the table reached that do not move,
 *   one list shared by the moves to it
 * @returns {{n:number,text:string,moves:{from:number[],to:number[]}[]}[]}
 */
export function numbered(moves) {
  // Those within one table first.
  const todo = [...moves].sort((a, b) => (a.source !== a.dest) - (b.source !== b.dest));
  const done = new Map();
  const placedIn = (m) => done.get(m.placed) ?? m.placed;
  const steps = [];
  while (todo.length) {
    const clear = todo.filter((m) => !todo.some((o) => o !== m && overlap(o.from, m.to)));
    const pool = clear.length ? clear : todo;
    let step = steps.at(-1);
    let move = step && pool.find((m) => joins(step, m, placedIn(m)));
    if (!move) {
      move = pool.find((m) => relation(m.to, placedIn(m)) >= 0) ?? pool[0];
      const base = placedIn(move);
      step = { ...move, base, where: relation(move.to, base), small: little(move), moves: [] };
      steps.push(step);
    }
    todo.splice(todo.indexOf(move), 1);
    step.moves.push({ from: move.from, to: move.to });
    done.set(move.placed, [...placedIn(move), move.to]);
  }
  return steps.map((step, i) => ({ n: i + 1, text: sentence(step), moves: step.moves }));
}
