// One more reservation on the tables that are already there: they do not move,
// they only give their free time.
import { moments, standsAt } from '../evening/timeline.js';
import { lexLess } from '../layout/specs.js';
import { geometry } from '../tables/geom.js';
import { placeKey } from '../tables/shape.js';
import { plain } from '../tables/sides.js';
import { heldFor, joined } from './fixed.js';
import { suits } from './unit.js';

/** The table set up at another minute: a move marked as done was the one of before. */
function setUpAt(t, s) {
  const moved = { ...t, s };
  delete moved.done;
  return moved;
}

export function byPlace(tables) {
  const places = new Map();
  for (const t of tables) places.set(placeKey(t), [...(places.get(placeKey(t)) ?? []), t]);
  return places;
}

/**
 * The fewest chairs that fit at a table while the group would hold it, 0 when it
 * does not stand all that time. `dress` gives each record with the seats it has
 * for the group asked about: by default the normal ones.
 */
export function chairCounter(tables, env, dress = plain) {
  const dressed = tables.map(dress);
  const spans = moments(tables);
  const counted = [];
  return (place, { from, ready }) => {
    let fewest = Infinity;
    spans.forEach((span, k) => {
      if (!(span.from < ready && from < span.to)) return;
      const here = place.find((t) => standsAt(t, Math.max(span.from, from)));
      counted[k] ??= geometry(
        span.idx.map((i) => dressed[i]),
        env,
      );
      fewest = Math.min(fewest, here ? counted[k][span.idx.indexOf(tables.indexOf(here))].n : 0);
    });
    return fewest;
  };
}

/**
 * The free time of one table around the group: the groups before and after it,
 * or null when another group holds the table then.
 */
function gapAt(place, group, groups) {
  let before = null;
  let after = null;
  for (const t of place) {
    if (t.p == null) continue;
    const time = heldFor(t, groups.get(t.p));
    if (time.ready <= group.from) {
      if (!before || time.ready > before.ready) before = { record: t, ...time };
    } else if (group.ready <= time.from) {
      if (!after || time.from < after.from) after = { record: t, ...time };
    } else return null;
  }
  return { before, after };
}

/**
 * The records of the table in the stretch around the group. In another one the
 * table has been taken away in between: it is not set up again to reach it.
 */
function standingWith(place, { from, ready }) {
  const stretch = joined(place).find(([s, e]) => s <= from && ready <= e);
  return place.filter((t) => (t.s ?? -Infinity) >= stretch[0] && (t.e ?? Infinity) <= stretch[1]);
}

/**
 * The list with the group on this table. The records around it give away free
 * time only: each still covers its own group from arrival until ready. As in the
 * search, the guest of a fixed table does not become fixed: its record has no
 * lock, and the fixed ones stay, one that had only free time the guest takes
 * ending when it arrives. `fixed` tells that this is the group's own fixed
 * table: then its record stays fixed.
 */
function seatAt(tables, place, { before, after }, group, fixed, dress = plain) {
  const here = standingWith(place, group);
  const prev = here.includes(before?.record) ? before : null;
  const next = here.includes(after?.record) ? after : null;
  let start = prev ? prev.ready : Math.min(...here.map((t) => t.s ?? -Infinity));
  let end = next ? group.ready : Math.max(...here.map((t) => t.e ?? Infinity));
  for (const t of here) {
    const s = t.s ?? -Infinity;
    if (fixed || !t.lock || t.p != null || s < start || (t.e ?? Infinity) > end) continue;
    if (s < group.from) start = group.from;
    else end = group.ready;
  }
  const out = tables.flatMap((t) => {
    if (!here.includes(t)) return [t];
    const s = t.s ?? -Infinity;
    const e = t.e ?? Infinity;
    if (t === prev?.record) return [e > prev.ready ? { ...t, e: prev.ready } : t];
    if (t === next?.record) return [s < group.ready ? setUpAt(t, group.ready) : t];
    if (t.p != null || e <= start || s >= end) return [t];
    // A free record keeps what lies outside the time the group takes.
    const kept = [...(s < start ? [{ ...t, e: start }] : []), ...(e > end ? [setUpAt(t, end)] : [])];
    // A fixed one is never lost: with nothing outside it stands for no time.
    return kept.length || !t.lock || fixed ? kept : [setUpAt(t, e)];
  });
  const record = { ...dress(here[0]), h: [...here[0].h], p: group.id };
  delete record.s;
  delete record.e;
  if (fixed) record.lock = true;
  else delete record.lock;
  if (Number.isFinite(start)) record.s = start;
  if (Number.isFinite(end)) record.e = end;
  if (record.s !== here[0].s) delete record.done;
  // A table brought from storage stays brought, whichever record of the place is taken.
  if (record.brought !== undefined && here.some((t) => t.carried)) record.carried = true;
  return [...out, record];
}

/**
 * The list with the group on the tables it has already, all of them and seats
 * counted together, however many they are; none when they do not serve or are
 * fewer than the tables asked for.
 * @param {string[]} mine the places of those tables
 */
export function* onOwn({ tables, places, chairs, groups, fixedOwn, dress, p }, mine, group) {
  // A stay of no minutes takes no time of any table: there is nothing to record.
  if (mine.length < group.tv || group.from === group.ready) return;
  let seats = 0;
  let out = tables;
  for (const key of mine) {
    const place = places.get(key);
    // A table it had that is no longer in the list takes nobody.
    const gap = place && suits(dress(place[0]), group, p, group.cap) && gapAt(place, group, groups);
    const here = gap ? chairs(place, group) : 0;
    if (!here) return;
    seats += here;
    out = seatAt(out, place, gap, group, fixedOwn.has(key), dress);
  }
  if (mine.length && seats >= group.p) yield out;
}

/**
 * The lists with the group on a table already there, the best first: with
 * comfort 'comodo' and no request, tables without heads; then fewest empty
 * seats, least time unused next to another group, position.
 */
export function* reused({ tables, places, chairs, groups, fixedOwn, dress = plain, p }, group) {
  if (group.tv > 1 || group.from === group.ready) return;
  const headsLast = p.comfort === 'comodo' && !group.cap;
  const found = [];
  for (const place of places.values()) {
    const t = dress(place[0]);
    if (!suits(t, group, p, group.cap)) continue;
    const gap = gapAt(place, group, groups);
    if (!gap) continue;
    const seats = chairs(place, group);
    if (seats < group.p) continue;
    const { before, after } = gap;
    const idle = Math.min(before ? group.from - before.ready : Infinity, after ? after.from - group.ready : Infinity);
    const heads = headsLast && t.h.some(Boolean) ? 1 : 0;
    found.push({ score: [heads, seats - group.p, idle, t.y, t.x], place, gap });
  }
  // Equal scores keep the order of the list.
  found.sort((a, b) => lexLess(b.score, a.score) - lexLess(a.score, b.score));
  for (const { place, gap } of found) {
    yield seatAt(tables, place, gap, group, fixedOwn.has(placeKey(place[0])), dress);
  }
}
