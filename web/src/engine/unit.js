// A unit is what the search places and takes away: the tables of a chain, or
// the several tables of one divided group. What it needs, and what it is worth.
import { rowCapacity } from '../layout/rows.js';
import { split } from '../layout/specs.js';
import { QUADRATA } from '../plan/rooms.js';
import { MAX_PER_TABLE, roomGroup } from '../plan/rules.js';
import { roomOfTable } from '../tables/place.js';
import { chairZones, seatsKey } from '../tables/shape.js';
import { headsOn } from '../tables/sides.js';
import { joinChain } from './chains.js';

/** How many more tables than needed a divided group may get. */
const MORE_TABLES = 6;

/**
 * @typedef {{chain:import('./chains.js').Chain,tables:object[],places?:object[]}} Unit
 * places: those of fixed.js, when the tables are fixed ones taken for their free time
 */

/** The fewest and the most tables of a chain. */
export function tableRange({ people, tv }) {
  const least = Math.max(tv, Math.ceil(people / MAX_PER_TABLE));
  return { least, most: Math.max(least, Math.min(least + MORE_TABLES, Math.floor(people / 6))) };
}

/** The chain of one group. */
export const single = (group) => joinChain({ groups: [], people: 0, room: -1, sh: 'A', cap: '', tv: group.tv }, group);

/** Seats of the tables already counted: a placed table changes only in its chosen seats. */
const counted = new WeakMap();

/** Seats planned at each table. */
export const seatsOf = (tables, { chair }) =>
  tables.map((t) => {
    let known = counted.get(t);
    const key = chair + seatsKey(t);
    if (known?.key !== key) counted.set(t, (known = { key, n: chairZones(t, chair).length }));
    return known.n;
  });

/**
 * Whether a table has the shape, the heads and the room a chain or a group asks
 * for. With comfort 'comodo' no request for heads means no heads, unless cap says
 * otherwise: for tables already there only what was asked counts.
 */
export function suits(t, chain, p, cap = chain.cap || (p.comfort === 'comodo' ? 'no' : '')) {
  return (
    (chain.sh === 'A' || t.sh === chain.sh) &&
    (!cap || headsOn(t).every((h) => h === +(cap === 'si'))) &&
    (chain.room < 0 || roomGroup(roomOfTable(t, p.merge), p) === roomGroup(chain.room, p))
  );
}

/** Whether the tables of a unit suit a chain as they are. */
export function holds({ tables }, chain, p) {
  const parts = split(chain.people, tables.length);
  const seats = seatsOf(tables, p);
  return tables.every((t, k) => seats[k] >= parts[k] && suits(t, chain, p));
}

/**
 * The fewest tables a unit could have where it stands: in the rows of the
 * Quadrata a table takes fewer people.
 */
function fewest({ chain, tables }, p) {
  const { least, most } = tableRange(chain);
  if (!p.rows || roomOfTable(tables[0], p.merge) !== QUADRATA) return least;
  const row = rowCapacity(p);
  return Math.ceil(chain.people / most) <= row ? Math.max(least, Math.ceil(chain.people / row)) : least;
}

/**
 * Smaller is better: people left out, groups divided beyond need, empty seats. No
 * table moves. A group with `w` counts for that many people (search.js).
 */
export function scoreOf(units, p) {
  let people = 0;
  let divided = 0;
  let empty = 0;
  for (const u of units) {
    const seats = seatsOf(u.tables, p).reduce((s, n) => s + n, 0);
    for (const g of u.chain.groups) {
      people += g.w ?? g.p;
      empty += seats - g.p;
    }
    if (u.tables.length > fewest(u, p)) divided++;
  }
  return [-people, divided, empty];
}
