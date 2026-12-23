// One more reservation on new tables. They stand the whole evening, so they are
// set up before opening and where they go does not depend on the time.
import { orientations, tableSpecs } from '../layout/specs.js';
import { roomGroup, roomGroups, seatGap } from '../plan/rules.js';
import { heightOf, shape, widthOf } from '../tables/shape.js';
import { placeOf } from './existing.js';
import { Places, tableRange } from './place.js';
import { Space } from './space.js';

/** Places checked without the reserved aisle before giving up. */
const TRIES = 8;

/** How far along the scan the next place is looked for, after one is refused. */
const STRIDE = 40;

/** Shapes tried without the reserved aisle, the best first, as in place.js. */
const SPECS = 3;

/** The tables in a Space. */
export function spaceOf(tables, env, lean) {
  const space = new Space(env, lean);
  tables.forEach((t) => space.add(t));
  return space;
}

/** The first position that one of the specs has in this room and scan order. */
function firstPlace(space, specs, { room, order }, counter) {
  for (const spec of specs) {
    for (const [rot, mir] of orientations(spec)) {
      const t = space.find({ ...spec, rot, mir }, room, order, counter);
      if (t) return t;
    }
  }
  return null;
}

/**
 * A table that, added to the Space, rules out the position t and the next
 * STRIDE cm of the scan: it lies just behind t, where the scan has been already.
 */
function marker(t, order, gap) {
  const back = order & 1 ? 1 : -1;
  if (order & 2) return { ...t, y: t.y + back * (heightOf(t) + gap - STRIDE) };
  return { ...t, x: t.x + back * (widthOf(t) + gap - STRIDE) };
}

/**
 * The lists with new tables for the group, in two series that never repeat a list.
 * clear() keeps the aisles free: the planner's own choice first, then each room
 * group by itself, in every scan order. squeezed() is for one table only: a few
 * places that respect walls, zones and gaps but not the reserved aisle, spread
 * over rooms and ends; the checks decide whether the way stays open.
 */
export function newTables(tables, group, env, stock) {
  const places = new Places(env, Infinity, tables, stock);
  const seen = new Set();
  const isNew = (added) => {
    const key = added.map(placeOf).sort().join(';');
    return !seen.has(key) && !!seen.add(key);
  };
  const withGroup = (added) => [...tables, ...added.map((t) => ({ ...t, p: group.id }))];

  function* clear() {
    const all = places.order;
    const choices = group.room < 0 ? [all, ...roomGroups(all, env.p)] : [all];
    // Rooms where the first scan finds nothing have nothing for the other scans either.
    const empty = new Set();
    for (let order = 0; order < 4; order++) {
      for (const rooms of choices) {
        if (empty.has(rooms)) continue;
        places.order = rooms;
        Array.from(places.seat(group, { lean: 0, order })); // one group: no need to pause
        const [unit] = places.units;
        places.take(places.units);
        places.order = all;
        // Nothing anywhere: the other ways of scanning would find nothing too.
        if (!unit && !order) empty.add(rooms);
        if (empty.has(all)) return;
        if (unit && isNew(unit.tables)) yield withGroup(unit.tables);
      }
    }
  }

  function* squeezed() {
    if (tableRange({ people: group.p, tv: group.tv }).least > 1) return;
    const specs = tableSpecs(group, env.p)
      .slice(0, SPECS)
      .filter((spec) => shape(spec).n <= places.stock);
    if (!specs.length) return;
    const joined = (r) => roomGroup(r, env.p) === roomGroup(group.room, env.p);
    const rooms =
      group.room < 0 ? places.order : [group.room, ...places.order.filter((r) => r !== group.room && joined(r))];
    // One Space for each scan order: the places taken from one end do not hide the other.
    const spaces = [];
    const counter = { n: 0 };
    let ways = [0, 1, 2, 3].flatMap((order) => rooms.map((room) => ({ room, order })));
    const empty = new Set();
    let tried = 0;
    while (ways.length) {
      const more = [];
      for (const way of ways) {
        if (empty.has(way.room)) continue;
        const space = (spaces[way.order] ??= spaceOf(tables, env, null));
        const t = firstPlace(space, specs, way, counter);
        if (!t && !way.order) empty.add(way.room);
        if (!t) continue;
        more.push(way);
        space.add(marker(t, way.order, seatGap(env.p)));
        if (!isNew([t])) continue;
        yield withGroup([t]);
        if (++tried === TRIES) return;
      }
      ways = more;
    }
  }

  return { clear, squeezed };
}
