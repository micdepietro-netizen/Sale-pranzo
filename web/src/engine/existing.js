// One more reservation on the tables that are already there: they do not move,
// they only give their free time.
import { moments, standsAt } from '../evening/timeline.js';
import { lexLess } from '../layout/specs.js';
import { roomGroup } from '../plan/rules.js';
import { geometry } from '../tables/geom.js';
import { roomOfTable } from '../tables/place.js';

// Records with the same key are one table, at different times.
export const placeOf = (t) => [t.x, t.y, t.sh, t.k, t.a, t.rot || 0, t.mir ? 1 : 0, t.h, t.in].join();

export function byPlace(tables) {
  const places = new Map();
  for (const t of tables) places.set(placeOf(t), [...(places.get(placeOf(t)) ?? []), t]);
  return places;
}

/**
 * The fewest chairs that fit at a table while the group would hold it, 0 when it
 * does not stand all that time.
 */
export function chairCounter(tables, env) {
  const spans = moments(tables);
  const counted = [];
  return (place, { from, ready }) => {
    let fewest = Infinity;
    spans.forEach((span, k) => {
      if (!(span.from < ready && from < span.to)) return;
      const here = place.find((t) => standsAt(t, Math.max(span.from, from)));
      counted[k] ??= geometry(
        span.idx.map((i) => tables[i]),
        env,
      );
      fewest = Math.min(fewest, here ? counted[k][span.idx.indexOf(tables.indexOf(here))].n : 0);
    });
    return fewest;
  };
}

/** Whether a table has the room, shape and heads the group asks for. */
function suits(t, group, p) {
  return (
    (group.sh === 'A' || t.sh === group.sh) &&
    (!group.cap || t.h.every((h) => h === +(group.cap === 'si'))) &&
    (group.room < 0 || roomGroup(roomOfTable(t, p.merge), p) === roomGroup(group.room, p))
  );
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
    const time = groups.get(t.p);
    if (!time) return null;
    if (time.ready <= group.from) {
      if (!before || time.ready > before.ready) before = { record: t, ...time };
    } else if (group.ready <= time.from) {
      if (!after || time.from < after.from) after = { record: t, ...time };
    } else return null;
  }
  return { before, after };
}

/**
 * The list with the group on this table. The records around it give away free
 * time only: each still covers its own group from arrival until ready.
 */
function seatAt(tables, place, { before, after }, group) {
  const start = before ? before.ready : Math.min(...place.map((t) => t.s ?? -Infinity));
  const end = after ? group.ready : Math.max(...place.map((t) => t.e ?? Infinity));
  const out = tables.flatMap((t) => {
    if (!place.includes(t)) return [t];
    const s = t.s ?? -Infinity;
    const e = t.e ?? Infinity;
    if (t === before?.record) return [e > before.ready ? { ...t, e: before.ready } : t];
    if (t === after?.record) return [s < group.ready ? { ...t, s: group.ready } : t];
    if (t.p != null || e <= start || s >= end) return [t];
    // A free record keeps what lies outside the time the group takes.
    return [...(s < start ? [{ ...t, e: start }] : []), ...(e > end ? [{ ...t, s: end }] : [])];
  });
  const record = { ...place[0], h: [...place[0].h], p: group.id };
  delete record.s;
  delete record.e;
  if (Number.isFinite(start)) record.s = start;
  if (Number.isFinite(end)) record.e = end;
  return [...out, record];
}

/**
 * The list with the group on the tables it has already, all of them and seats
 * counted together, however many they are; none when they do not serve or are
 * fewer than the tables asked for.
 * @param {string[]} mine the places of those tables
 */
export function* onOwn({ tables, places, chairs, groups, p }, mine, group) {
  if (mine.length < group.tv) return;
  let seats = 0;
  let out = tables;
  for (const key of mine) {
    const place = places.get(key);
    const gap = suits(place[0], group, p) && gapAt(place, group, groups);
    const here = gap ? chairs(place, group) : 0;
    if (!here) return;
    seats += here;
    out = seatAt(out, place, gap, group);
  }
  if (mine.length && seats >= group.p) yield out;
}

/**
 * The lists with the group on a table already there, the best first: with
 * comfort 'comodo' and no request, tables without heads; then fewest empty
 * seats, least time unused next to another group, position.
 */
export function* reused({ tables, places, chairs, groups, p }, group) {
  if (group.tv > 1) return;
  const headsLast = p.comfort === 'comodo' && !group.cap;
  const found = [];
  for (const place of places.values()) {
    const [t] = place;
    if (!suits(t, group, p)) continue;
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
  for (const { place, gap } of found) yield seatAt(tables, place, gap, group);
}
