// One more reservation on new tables. They stand the whole evening, so they are
// set up before opening and where they go does not depend on the time.
import { bbox } from '../core/geometry.js';
import { orientations, tableSpecs } from '../layout/specs.js';
import { SPECS, roomGroup, roomGroups, seatGap } from '../plan/rules.js';
import { chairZones, heightOf, modulesOf, placeKey, shape, widthOf } from '../tables/shape.js';
import { Places } from './place.js';
import { Space } from './space.js';
import { tableRange } from './unit.js';

// Lists checked before giving up: with the aisles free (enough for one scan of
// every choice of rooms), then without the reserved one. New tables cost a question
// 20 checks at most, or 28 with a side passage wider than the gap: the first are tried twice.
const CLEAR_TRIES = 8;
const TRIES = 12;

/** How far along the scan the next place is looked for, after one is refused. */
const STRIDE = 40;

/** The tables in a Space. */
function spaceOf(tables, env, lean) {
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
 * size is [width, height] of what the two of them take: with the chairs, or the
 * modules alone, which rules out t even where the marker's chairs do not fit.
 */
function marker(t, order, gap, [w, h]) {
  const back = order & 1 ? 1 : -1;
  if (order & 2) return { ...t, y: t.y + back * (h + gap - STRIDE) };
  return { ...t, x: t.x + back * (w + gap - STRIDE) };
}

/**
 * The lists with new tables for the group, in two series that never repeat a list.
 * clear() keeps the aisles free: the planner's own choice first, then each room
 * group by itself, in every scan order. squeezed() is for one table only: a few
 * places that respect walls, zones and gaps but not the reserved aisle, spread
 * over rooms and ends; the checks decide whether the way stays open.
 * gap: the least distance from a new table to the others, seatGap if not given.
 * emptied() is the Space of clear() without the tables, once clear() has ended:
 * the same for whoever needs an empty one with the aisles reserved.
 */
export function newTables(tables, group, env, stock, gap = seatGap(env.p)) {
  const places = new Places(env, tables, stock, undefined, undefined, gap);
  const seen = new Set();
  const isNew = (added) => {
    const key = added.map(placeKey).sort().join(';');
    return !seen.has(key) && !!seen.add(key);
  };
  const withGroup = (added) => [...tables, ...added.map((t) => ({ ...t, p: group.id }))];

  /**
   * Where to look, as [rooms in order, requested room]: all together, then each
   * group of joined rooms, then each room by itself. A requested room cannot be
   * left out: the rooms joined to it go before it in turn.
   */
  function choicesOf(all) {
    if (group.room >= 0) {
      const joined = all.filter((r) => roomGroup(r, env.p) === roomGroup(group.room, env.p));
      return [group.room, ...joined.filter((r) => r !== group.room)].map((room) => [all, room]);
    }
    const lists = [all, ...roomGroups(all, env.p), ...all.map((r) => [r])];
    return [...new Map(lists.map((rooms) => [String(rooms), [rooms, group.room]])).values()];
  }

  function* clear() {
    const all = places.order;
    const choices = choicesOf(all);
    // Where the first scan finds nothing, the other scans find nothing either.
    const empty = new Set();
    let tried = 0;
    for (let order = 0; order < 4; order++) {
      for (const choice of choices) {
        if (empty.has(choice)) continue;
        const [rooms, room] = choice;
        places.order = rooms;
        Array.from(places.seat({ ...group, room }, order)); // one group: no need to pause
        const [unit] = places.units;
        places.take(places.units);
        places.order = all;
        if (!unit && !order) empty.add(choice);
        // Nothing with all the rooms together: nothing anywhere.
        if (empty.has(choices[0])) return;
        if (!unit || !isNew(unit.tables)) continue;
        yield withGroup(unit.tables);
        if (++tried === CLEAR_TRIES) return;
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
    // One Space, holding the markers of one scan order at a time: the places
    // taken from one end do not hide those taken from the other.
    let space = null;
    let held = 0;
    const markers = [[], [], [], []];
    const spaceFor = (order) => {
      space ??= spaceOf(tables, env, null);
      if (order !== held) {
        markers[held].forEach((m) => space.remove(m));
        markers[order].forEach((m) => space.add(m));
        held = order;
      }
      return space;
    };
    const counter = { n: 0 };
    let ways = [0, 1, 2, 3].flatMap((order) => rooms.map((room) => ({ room, order })));
    const empty = new Set();
    let tried = 0;
    while (ways.length) {
      const more = [];
      for (const way of ways) {
        if (empty.has(way.room)) continue;
        const t = firstPlace(spaceFor(way.order), specs, way, counter);
        if (!t && !way.order) empty.add(way.room);
        if (!t) continue;
        more.push(way);
        // The same place again: the marker's chairs did not fit and it hid nothing.
        const found = JSON.stringify(t);
        const size =
          found === way.last
            ? [widthOf(t), heightOf(t)]
            : bbox([...modulesOf(t), ...chairZones(t, env.p.chair)]).slice(2);
        way.last = found;
        const mark = marker(t, way.order, gap, size);
        markers[way.order].push(mark);
        space.add(mark);
        if (!isNew([t])) continue;
        yield withGroup([t]);
        if (++tried === TRIES) return;
      }
      ways = more;
    }
  }

  function emptied() {
    tables.forEach((t) => places.space.remove(t));
    return places.space;
  }

  return { clear, squeezed, emptied };
}
