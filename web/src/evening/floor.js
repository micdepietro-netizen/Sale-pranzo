// Which records are on the floor at a minute. A set-up cannot have happened
// while a group is still at one of its tables: until the group is gone the old
// records stay, all of them, and what was to be made of them waits.
import { standsAt } from './timeline.js';

const present = (status) => status === 'seated' || status === 'late';

/** Takes `floor` through the changes of minute `cut`, as far as they can be made. */
function change(floor, cut, { evening, holderOf }) {
  const held = (old) => {
    const h = holderOf(old);
    // The group was there before, at a record that was to be gone by now.
    return present(h?.status) && evening.own(h.id).some((u) => (u.e ?? Infinity) <= cut && evening.near(old).has(u));
  };
  // What the staff say has happened, has happened: "Fatto", or its group arrived.
  const said = (made) => made.done || evening.byId.get(made.p)?.arr != null;
  const units = evening.unitsAt(cut);
  const off = new Set(
    units.filter((u) => u.olds.some((t) => !floor.has(t)) || (u.changes && !u.news.some(said) && u.olds.some(held))),
  );
  const clash = (made, kept) => {
    const name = evening.nameOf(made);
    return kept.some((f) => evening.near(made).has(f) || (name !== '?' && evening.nameOf(f) === name));
  };
  // What a waiting set-up leaves in place can keep another one waiting.
  let more = off.size > 0;
  while (more) {
    const leaving = new Set(units.filter((u) => !off.has(u)).flatMap((u) => u.olds));
    const kept = [...floor].filter((t) => !leaving.has(t));
    const stuck = units.filter((u) => !off.has(u) && u.news.some((t) => clash(t, kept)));
    stuck.forEach((u) => off.add(u));
    more = stuck.length > 0;
  }
  const done = units.filter((u) => !off.has(u));
  done.forEach((u) => u.olds.forEach((t) => floor.delete(t)));
  done.forEach((u) => u.news.forEach((t) => floor.add(t)));
}

/** A group not marked whose table has not been set up is waiting for it. */
function waitingFor(floor, { evening, at }) {
  return new Set(
    evening.reservations
      .filter((r) => r.arr == null && r.left == null)
      .filter((r) => {
        const own = evening.own(r.id);
        return own.some((t) => standsAt(t, at)) && !own.some((t) => floor.has(t));
      })
      .map((r) => r.id),
  );
}

/**
 * The records on the floor at the minute, in the order of the tables, and the
 * groups waiting for theirs.
 * @param {{evening:object,at:number,status:(r:object)=>({status:string}|null),
 *   holderOf:(t:object)=>({id:number,status:string}|null)}} minute
 * @returns {{records:object[],waiting:Set<number>}}
 */
export function floorOf(minute) {
  const { evening, at, status } = minute;
  // Only a group still at a table whose time is over can hold a change back.
  const over = evening.reservations.some(
    (r) => present(status(r)?.status) && evening.own(r.id).some((t) => (t.e ?? Infinity) <= at),
  );
  if (!over) return { records: evening.tables.filter((t) => standsAt(t, at)), waiting: new Set() };
  const floor = new Set(evening.tables.filter((t) => t.s === undefined));
  for (const cut of evening.cuts) {
    if (cut > at) break;
    change(floor, cut, minute);
  }
  return { records: evening.tables.filter((t) => floor.has(t)), waiting: waitingFor(floor, minute) };
}
