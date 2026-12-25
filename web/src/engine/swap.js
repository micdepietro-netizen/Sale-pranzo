// Who makes room for whom: the change of tables proposed for a group still out,
// where one or two groups that have a table are settled elsewhere, and the groups
// without a table that give way to one that had it.
import { presence } from '../evening/now.js';
import { placeKey } from '../tables/shape.js';
import { plain } from '../tables/sides.js';
import { fit } from './insert.js';
import { outside } from './verdict.js';

// The ceilings: groups still out it is made for, single moves and pairs tried
// for each. Then, one allowance for the single moves and one for the pairs, which
// cost twice as much and find far less: changes tried in all, and their work.
export const OUT_TRIED = 4;
export const SINGLES = 6;
export const PAIRS = 6;
export const CHANGES = 12;
export const PAIR_CHANGES = 6;
export const CHANGE_WORK = 300000;
export const PAIR_WORK = 100000;
// Groups without a table taken out, at most, for one that had it.
export const GIVE_WAY = 4;

/** The list without the group: its tables go back to storage, or stay free when they cannot. */
function without(tables, id, carried) {
  const shared = new Set(tables.filter((t) => t.p !== id).map(placeKey));
  return tables.flatMap((t) => {
    if (t.p !== id) return [t];
    return carried && !shared.has(placeKey(t)) ? [] : [{ ...plain(t), p: null }];
  });
}

/** The groups that may change table for this one: those at a table at the same time, the closest in size first. */
function movable(tables, group, evening, now) {
  const { sim } = evening;
  const locked = new Set(tables.filter((t) => t.lock).map((t) => t.p));
  const seated = new Set(tables.map((t) => t.p));
  return outside(evening, [])
    .filter(({ r, group: g }) => seated.has(r.id) && !locked.has(r.id) && g.from < group.ready && group.from < g.ready)
    .filter(({ r }) => now == null || presence(r, sim, now) === 'due')
    .sort(
      (a, b) =>
        (a.group.p < group.p) - (b.group.p < group.p) ||
        Math.abs(a.group.p - group.p) - Math.abs(b.group.p - group.p) ||
        a.group.from - b.group.from ||
        a.r.id - b.r.id,
    );
}

/** The list with the group in and those displaced seated elsewhere, or null. */
function change(tables, wanted, displaced, input, { carried, layouts }) {
  let out = displaced.reduce((list, { r }) => without(list, r.id, carried), tables);
  let work = 0;
  for (const { r } of [wanted, ...displaced]) {
    const got = fit(out, r, { ...input, tables: out }, { own: [], times: false, ways: 'plain', layouts });
    work += got.work;
    if (!got.tables) return { tables: null, work };
    out = got.tables;
  }
  return { tables: out, work };
}

/** The sets of one or of two groups to displace, within the ceilings. */
function displacements(list, size) {
  if (size === 1) return list.slice(0, SINGLES).map((a) => [a]);
  const near = list.slice(0, SINGLES);
  return near.flatMap((a, i) => near.slice(i + 1).map((b) => [a, b])).slice(0, PAIRS);
}

/**
 * Looks for the changes that seat the groups still out, never moving one at its
 * table or fixed: one displaced group first, then two. A pause after each change tried.
 * @param {number} limit the most work of all the changes together
 * @returns {Generator<null,{tables:object[],work:number}>} the list with those
 *   seated that way, the one given when there is none
 */
export function* changeTables(evening, start, input, { carried, limit }) {
  const { sim, layouts } = evening;
  const now = input.now ?? null;
  let tables = start;
  let work = 0;
  for (const [size, most, ceiling] of [
    [1, CHANGES, CHANGE_WORK],
    [2, PAIR_CHANGES, PAIR_WORK],
  ]) {
    let tried = 0;
    let spent = 0;
    for (const wanted of outside(evening, tables).slice(0, OUT_TRIED)) {
      if (tables.some((t) => t.p === wanted.r.id)) continue;
      for (const displaced of displacements(movable(tables, wanted.group, evening, now), size)) {
        if (tried >= most || spent >= ceiling || work >= limit) break;
        tried++;
        const got = change(tables, wanted, displaced, { ...input, sim }, { carried, layouts });
        spent += got.work;
        work += got.work;
        yield null;
        if (got.tables && evening.plan(got.tables).clean) {
          tables = got.tables;
          break;
        }
      }
    }
  }
  return { tables, work };
}

/**
 * Seats each group of `lost`, that had a table and has none in this list: as
 * fitGroup would or else after taking out, one at a time and the smallest first,
 * groups of its time that had no table (`had`: those that did).
 * @returns {Generator<null,{tables:object[]|null,wall:number[],work:number}>} tables
 *   is null when one of them has no place
 */
export function* giveWay(evening, start, lost, had, input, carried) {
  const { layouts } = evening;
  let tables = start;
  let work = 0;
  const wall = [];
  const all = outside(evening, []);
  // One whose time or people cannot be read cannot be seated again.
  if (lost.some((id) => !all.some((o) => o.r.id === id))) return { tables: null, wall, work };
  for (const { r, group } of all.filter(({ r }) => lost.includes(r.id))) {
    const newcomers = all
      .filter((n) => !had.has(n.r.id) && tables.some((t) => t.p === n.r.id))
      .filter((n) => n.group.from < group.ready && group.from < n.group.ready)
      .sort((a, b) => a.group.p - b.group.p || a.r.id - b.r.id)
      .slice(0, GIVE_WAY);
    let got = fit(tables, r, { ...input, tables }, { times: false, layouts });
    work += got.work;
    yield null;
    for (const n of newcomers) {
      if (got.tables) break;
      tables = without(tables, n.r.id, carried);
      got = fit(tables, r, { ...input, tables }, { own: [], times: false, ways: 'plain', layouts });
      work += got.work;
      yield null;
    }
    if (!got.tables) return { tables: null, wall, work };
    tables = got.tables;
    if (got.wall) wall.push(r.id);
  }
  return { tables, wall, work };
}
