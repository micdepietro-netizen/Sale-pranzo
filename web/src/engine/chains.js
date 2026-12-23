// Chains: groups that use the same table one after the other. A chain asks for
// one table, sized on its largest group.
import { interval } from '../evening/timeline.js';
import { lexLess, tableSpecs } from '../layout/specs.js';
import { roomIndex } from '../plan/rooms.js';
import { shape } from '../tables/shape.js';

/**
 * @typedef {{id:number,p:number,room:number,sh:string,cap:string,tv:number,from:number,to:number,ready:number}} Group
 * room -1, sh 'A' and cap '' are free: the group has no request.
 * @typedef {{groups:Group[],people:number,room:number,sh:string,cap:string,tv:number}} Chain
 * groups by arrival; people is the largest of them; room, sh and cap are what any of them asks for.
 */

/**
 * What the engine needs of a reservation, or null when its time cannot be read
 * or it has no people.
 * @returns {Group|null}
 */
export function groupOf(reservation, sim) {
  const span = interval(reservation, sim);
  const p = +reservation.p;
  if (!span || !Number.isFinite(p) || p <= 0) return null;
  return {
    id: reservation.id,
    p,
    room: roomIndex(reservation.r),
    sh: reservation.sh || 'A',
    cap: reservation.cap || '',
    tv: Math.max(1, Math.min(Math.trunc(p), Math.trunc(reservation.tv) || 1)),
    ...span,
  };
}

export const byArrival = (a, b) => a.from - b.from || (a.id > b.id) - (a.id < b.id);

/** The order of a chain: at the same minute, the table that is ready first was used first. */
const inTurn = (a, b) => a.from - b.from || a.ready - b.ready || byArrival(a, b);

/** Modules of the tv tables of `people`, each as large as the largest one. */
function modulesFor(people, { sh, cap, tv }, settings) {
  return shape(tableSpecs({ p: Math.ceil(people / tv), sh, cap }, settings)[0]).n * tv;
}

/**
 * The chain with one more group. It does not check the rules: see fitsChain.
 * @returns {Chain} a new chain
 */
export function joinChain(chain, group) {
  return {
    groups: [...chain.groups, group].sort(inTurn),
    people: Math.max(chain.people, group.p),
    room: chain.room < 0 ? group.room : chain.room,
    sh: chain.sh === 'A' ? group.sh : chain.sh,
    cap: chain.cap || group.cap,
    tv: chain.tv,
  };
}

/**
 * Whether the group can share the table of the chain: same number of tables,
 * requests that agree, the table ready before the next arrival, and a table at
 * most one module larger than what each group would need alone. With comfort
 * 'comodo' no request for heads means no heads, as in tableSpecs.
 * @param {Chain} chain
 * @param {Group} group
 * @param {{chair:number,comfort:string}} settings as env.p: they size the tables
 */
export function fitsChain(chain, group, settings) {
  const agree = (a, b, free) => a === free || b === free || a === b;
  const heads = (cap) => cap || (settings.comfort === 'comodo' ? 'no' : '');
  if (group.tv !== chain.tv) return false;
  if (!agree(chain.room, group.room, -1) || !agree(chain.sh, group.sh, 'A')) return false;
  if (!agree(heads(chain.cap), heads(group.cap), '')) return false;
  if (!chain.groups.every((g) => g.ready <= group.from || group.ready <= g.from)) return false;
  const joined = joinChain(chain, group);
  const size = modulesFor(joined.people, joined, settings);
  return joined.groups.every((g) => size - modulesFor(g.p, g, settings) <= 1);
}

/** Minutes the table stays ready and unused between the group and its nearest neighbour in the chain. */
function idle(chain, group) {
  return Math.min(...chain.groups.map((g) => Math.max(group.from - g.ready, g.from - group.ready)));
}

/**
 * Puts the groups in chains, those that need the larger tables first. Each goes
 * to the chain where it leaves fewest seats empty, then waits least.
 * @param {Group[]} groups
 * @param {{chair:number,comfort:string}} settings as env.p
 * @returns {Chain[]} in the order they were started, the larger tables first
 */
export function buildChains(groups, settings) {
  const sized = groups.map((group) => ({ group, n: modulesFor(group.p, group, settings) }));
  sized.sort((a, b) => b.n - a.n || byArrival(a.group, b.group));
  const chains = [];
  for (const { group } of sized) {
    let best = -1;
    let score;
    chains.forEach((chain, i) => {
      if (!fitsChain(chain, group, settings)) return;
      const s = [Math.max(chain.people, group.p) - group.p, idle(chain, group)];
      if (best < 0 || lexLess(s, score)) [best, score] = [i, s];
    });
    if (best < 0) chains.push(joinChain({ groups: [], people: 0, room: -1, sh: 'A', cap: '', tv: group.tv }, group));
    else chains[best] = joinChain(chains[best], group);
  }
  return chains;
}
