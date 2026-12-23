// The single judge of an evening: every check at every moment. Warnings are in
// Italian because they are shown to people.
import { analyze } from '../checks/analyze.js';
import { hhmm, toMinutes } from '../core/format.js';
import { geometry } from '../tables/geom.js';
import { modulesOf } from '../tables/shape.js';
import { movesBetween } from './moves.js';
import { interval, moments } from './timeline.js';

/** What analyze reads of a record: equal keys give equal warnings. */
const look = (t) => JSON.stringify([t.x, t.y, t.sh, t.k, t.a, t.rot, t.mir, t.h, t.in, t.p]);

/** The group whose move limit a slide counts for, or undefined when none does. */
function mover(move, after, at, groups) {
  const arrival = after.find((t) => modulesOf(t).some(([x, y]) => x === move.to[0] && y === move.to[1]));
  if (groups.has(arrival.p)) return groups.get(arrival.p);
  const starting = after.filter((t) => t.s === at && groups.has(t.p)).map((t) => t.p);
  return groups.get(starting.sort((a, b) => a - b)[0]);
}

/**
 * Checks the tables of a whole evening.
 * @param {object[]} tables table records, with optional s and e
 * @param {{id:number,n:string,t?:string,d?:number|string,arr?:number,left?:number}[]} reservations
 * @param {{p:object,floor:object,zones:number[][],resById:(id:number)=>object|undefined}} env as for analyze
 * @param {{open:string,reset:number|string}} sim
 * @param {{stock:number|null,maxMoves:number|null}} limits null means no limit
 * @returns {{warnings:string[],moves:{at:number,from:number[],to:number[]}[],moments:{from:number,to:number,idx:number[]}[]}}
 */
export function checkEvening(tables, reservations, env, sim, limits) {
  const warnings = new Set();
  const groups = new Map(reservations.map((r) => [r.id, { name: r.n, time: interval(r, sim) }]));
  const spans = moments(tables);
  const standing = spans.map((span) => span.idx.map((i) => tables[i]));

  const analysed = new Set();
  let used = 0;
  for (const list of standing) {
    const key = list.map(look).sort().join();
    if (!analysed.has(key)) {
      analysed.add(key);
      const { g, V, msgs } = analyze(list, env);
      msgs.forEach((m) => warnings.add(m));
      V.forEach((v, i) => v.forEach((m) => warnings.add(`${g[i].id}: ${m}`)));
    }
    used = Math.max(
      used,
      list.reduce((n, t) => n + modulesOf(t).length, 0),
    );
  }
  if (limits.stock != null && used > limits.stock) {
    warnings.add(`Servono ${used} tavoli da 80 × 80, ne avete ${limits.stock}`);
  }

  for (const t of tables) {
    const group = groups.get(t.p);
    if (!group?.time) continue;
    const { from, ready } = group.time;
    if ((t.s ?? -Infinity) > from || (t.e ?? Infinity) < ready) {
      warnings.add(`${group.name}: il suo tavolo non è pronto alle ${hhmm(from)}`);
    }
  }

  const moves = [];
  for (let k = 1; k < spans.length; k++) {
    const at = spans[k].from;
    const before = standing[k - 1];
    const after = standing[k];
    const seated = (t) => {
      const time = groups.get(t.p)?.time;
      return !!time && time.from <= at && at < time.ready;
    };
    // Only what already stands can be in the way: nobody sits at a table not yet set up.
    const occupied = geometry(before, env).flatMap((g, i) => (seated(before[i]) ? g.fp : []));
    const change = movesBetween(before, after, occupied, env);
    moves.push(...change.moves.map((move) => ({ at, ...move })));
    // Before opening the room is being set up: nothing limits what is carried where.
    if (at < toMinutes(sim.open)) continue;
    if (change.blocked) warnings.add(`Alle ${hhmm(at)}: un tavolo non può arrivare al suo posto`);

    const count = new Map();
    for (const move of change.moves) {
      const group = mover(move, after, at, groups);
      if (group) count.set(group, (count.get(group) || 0) + 1);
    }
    for (const [group, n] of count) {
      if (limits.maxMoves != null && n > limits.maxMoves) {
        warnings.add(`Alle ${hhmm(at)}: servono ${n} spostamenti per ${group.name}, il limite è ${limits.maxMoves}`);
      }
    }
  }
  return { warnings: [...warnings], moves, moments: spans };
}
