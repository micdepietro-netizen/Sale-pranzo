// The list of the moves of an evening: one entry for each set-up during service,
// after one for the preparation of the room. The moves are those of
// checkEvening; here they are gathered and named.
import { hhmm, toMinutes } from '../core/format.js';
import { modulesOf } from '../tables/shape.js';
import { checkEvening } from './check.js';
import { eveningOf } from './evening.js';
import { minuteOf, nameOf } from './groups.js';
import { tableNames } from './names.js';
import { laterOn, takers } from './now.js';
import { numbered } from './sentences.js';
import { corners, kindOf, renamed, servedBy, setUps, takenApart, unique } from './setups.js';
import { interval, moments, standsAt } from './timeline.js';

/**
 * @typedef {object} MoveEntry
 * @property {'setup'|'join'|'split'|'move'|'place'|'bring'} kind setup: the room
 *   is prepared; join, split: fewer or more tables after; move: tables pass from
 *   one to another; place: whole tables go elsewhere; bring: tables come from
 *   storage with the evening begun
 * @property {number} at          minute of the set-up; for setup the start of service
 * @property {string} title
 * @property {string} [key]       only for bring: what stays the same while the row does
 * @property {string} [detail]    only for setup
 * @property {{id:number,name:string,people:number,arrival:number}[]} groups whom it is for
 * @property {string[]} tables    names of the tables involved, before and after
 * @property {{n:number,text:string,moves:{from:number[],to:number[]}[]}[]} moves the
 *   steps in the order to do them, equal moves in one; a step with no moves says
 *   that a part which stays changes name
 * @property {number} modules     how many modules move
 * @property {number} blocked     how many cannot get to their place
 * @property {{table:string,id:number,name:string}[]} occupied groups now at a
 *   table that is to be taken apart
 * @property {string} [coming]    who is still awaited at those tables before the
 *   set-up, in a sentence
 * @property {number[]} records   indexes of the records on which "Fatto" writes
 *   done, or carried for bring
 * @property {boolean} done
 * @property {boolean} [used]     only for bring: done because a group arrived has
 *   used the table, so there is nothing to take back
 * @property {boolean} late       its minute is past and it is not done
 * @property {number|null} in     minutes left, while it is neither done nor late
 */

const list = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} e ${words.at(-1)}`);
const byNumber = (a, b) => a.localeCompare(b, 'it', { numeric: true });

/** The groups of the records, in order of arrival. */
function groupsOf(records, byId, sim) {
  return unique(records.map((t) => t.p))
    .flatMap((p) => {
      const r = byId.get(p);
      const time = r && interval(r, sim);
      return time ? [{ id: r.id, name: nameOf(r), people: +r.p, arrival: time.from }] : [];
    })
    .sort((a, b) => a.arrival - b.arrival || a.id - b.id);
}

/**
 * The groups at the tables of `set` now that sat there before the minute of the
 * set-up: "Fatto" says they have gone, also when it is pressed before that
 * minute. Pressed late, a group come afterwards is another matter.
 */
function occupants(set, at, { names, tables, minute }) {
  if (!minute) return [];
  const arriving = set.news.map((t) => t.p);
  const found = unique([...set.moves.map((x) => x.old), ...set.olds]).flatMap((t) => {
    const holder = minute.use(t).holder;
    const stays = holder?.status === 'late' || holder?.status === 'seated';
    // Seated before that minute, at a table that stood there before it.
    const earlier =
      stays &&
      holder.from < at &&
      minute.evening.own(holder.id).some((u) => (u.s ?? -Infinity) < at && minute.evening.near(t).has(u));
    return earlier && !arriving.includes(holder.id)
      ? [{ table: names[tables.indexOf(t)], id: holder.id, name: holder.name }]
      : [];
  });
  return found
    .filter((x, i) => found.findIndex((y) => y.id === x.id) === i)
    .sort((a, b) => byNumber(a.table, b.table) || a.id - b.id);
}

/**
 * The groups still to arrive before the minute of the set-up at one of the
 * tables it takes apart, as a sentence; null when there is none.
 */
function awaited(set, at, { names, tables, byId, sim, minute }) {
  if (!minute) return null;
  const arriving = set.news.map((t) => t.p);
  const olds = unique([...set.moves.map((x) => x.old), ...set.olds]);
  const sentences = [...byId.values()]
    .flatMap((r) => {
      const time = r.arr == null && r.left == null && !arriving.includes(r.id) && interval(r, sim);
      const status = time && minute.groupStatus(r)?.status;
      if (!(status === 'booked' || status === 'expected') || time.from >= at) return [];
      const all = minute.evening.own(r.id);
      // A table given to a group already late stands from then only.
      const first = Math.max(time.from, Math.min(...all.map((t) => t.s ?? -Infinity)));
      const own = first < at ? all.filter((t) => standsAt(t, first)) : [];
      const old = olds.find((o) => own.some((t) => minute.evening.near(o).has(t)));
      return old ? [{ from: time.from, table: names[tables.indexOf(old)], name: nameOf(r) }] : [];
    })
    .sort((a, b) => a.from - b.from)
    .map((x) => `al tavolo ${x.table} è atteso ${x.name} alle ${hhmm(x.from)}`)
    .join(', ');
  return sentences ? `${sentences[0].toUpperCase()}${sentences.slice(1)}.` : null;
}

/** The steps of a set-up: first the parts that change name where they are. */
function stepsOf(set, nameAt) {
  const standing = set.after.map(nameAt);
  const had = [...set.olds, ...set.after.filter((t) => !set.news.includes(t))].map(nameAt);
  const placed = new Map(
    set.news.map((t) => [t, corners(t).filter((c) => !set.moves.some((x) => String(x.move.to) === String(c)))]),
  );
  const said = renamed(set, nameAt).map((text) => ({ text, moves: [] }));
  const moves = numbered(
    set.moves.map(({ move, old, made }) => ({
      ...move,
      source: nameAt(old),
      dest: nameAt(made),
      single: modulesOf(old).length === 1,
      stays: standing.includes(nameAt(old)),
      fresh: !had.includes(nameAt(made)) && !placed.get(made).length,
      placed: placed.get(made),
    })),
  );
  return [...said, ...moves].map((step, i) => ({ n: i + 1, text: step.text, moves: step.moves }));
}

/** One set-up of service as an entry of the list. */
function entryOf(set, at, context) {
  const { tables, names, byId, sim, now } = context;
  const nameAt = (t) => names[tables.indexOf(t)];
  const kind = kindOf(set);
  let groups = groupsOf(servedBy(set), byId, sim);
  // Free tables move to make room for who sits down now.
  if (!groups.length) {
    const starting = tables.filter((t) => t.s === at);
    groups = groupsOf(starting, byId, sim).slice(0, 1);
  }
  const sources = unique(set.moves.map((x) => nameAt(x.old)));
  const involved = unique([...set.olds, ...set.news].map(nameAt)).sort(byNumber);
  const subject = kind === 'join' || !sources.length ? set.olds : takenApart(set);
  const moved = kind === 'move' || kind === 'place';
  const about = moved && sources.length ? sources : subject.map(nameAt);
  const verb = { join: 'Unisci', split: 'Separa', move: 'Sposta', place: 'Sposta' }[kind];
  const whom = groups.length ? ` per ${list(groups.map((g) => g.name))}` : '';
  const records = set.news.map((t) => tables.indexOf(t));
  const done = records.length > 0 && set.news.every((t) => t.done);
  const occupied = done ? [] : occupants(set, at, context);
  const coming = done ? null : awaited(set, at, context);
  return {
    ...(coming && { coming }),
    kind,
    at,
    title: `${verb} ${list(unique(about.length ? about : involved).sort(byNumber))}${whom}`,
    groups,
    tables: involved,
    moves: stepsOf(set, nameAt),
    modules: set.moves.length,
    blocked: set.blocked,
    occupied,
    records,
    done,
    late: !done && now !== null && now > at,
    in: !done && now !== null && now <= at ? at - now : null,
  };
}

const tablesText = (n) => (n === 1 ? '1 tavolo' : `${n} tavoli`);

/** The words of the row for tables from storage; among: it has more than one step. */
export const BRING = {
  title: (names, group) => `Aggiungi ${list(names)} per ${group}`,
  step: (name, modules, among) => (among ? `${name}: aggiungi ` : 'Aggiungi ') + tablesText(modules),
  count: (modules) => `${tablesText(modules)} da aggiungere`,
};

/**
 * Who needs a table from storage first, and the minute a change of the tables
 * first uses it. Before it is carried it may be joined, divided, moved or left
 * by its group: what takes its floor or modules counts. A group marked as
 * arrived since the table was asked for has used it, so it is in the room.
 */
function useOf(table, { tables, names, byId, sim, env }, setups) {
  const reached = new Set([table]);
  let changed = Infinity;
  // A set visits also what is added while going through it.
  for (const t of reached) {
    if (t.e === undefined) continue;
    const name = names[tables.indexOf(t)];
    if (setups.some((s) => s.at === t.e && s.tables.includes(name))) changed = Math.min(changed, t.e);
    [...laterOn(tables, t), ...takers(tables, t, env)].forEach((u) => reached.add(u));
  }
  const used = [...reached].some((u) => byId.get(u.p)?.arr > table.brought);
  // A group gone needs no table, unless it was brought already.
  const coming = [...reached].filter((u) => used || table.carried || byId.get(u.p)?.left == null);
  return { group: groupsOf(coming, byId, sim)[0], changed, used };
}

/** A row for the tables asked from storage at once for a group. */
function bringing(context, setups) {
  const { tables, names, now } = context;
  const rows = new Map();
  tables.forEach((t, i) => {
    // With a set-up time it is moved by a set-up, which has its own row.
    if (t.brought === undefined || t.s !== undefined) return;
    const { group, changed, used } = useOf(t, context, setups);
    if (!group) return;
    const done = used || !!t.carried;
    // Not by the time of the row: an arrival changes it, and the row stays the same.
    const key = [t.brought, group.id, done].join();
    const at = Math.max(t.brought, Math.min(group.arrival, changed));
    if (!rows.has(key)) rows.set(key, { at, brought: t.brought, group, done, used, records: [], found: [] });
    const row = rows.get(key);
    row.at = Math.min(row.at, at);
    row.records.push(i);
    row.used ||= used;
    row.found.push({ name: names[i], modules: modulesOf(t).length });
  });
  return [...rows.values()].map(({ at, brought, group, done, used, records, found }) => {
    // Apart from the one still to do of the same group and question.
    const apart = done && rows.has([brought, group.id, false].join());
    found.sort((a, b) => byNumber(a.name, b.name));
    const involved = found.map((x) => x.name);
    return {
      kind: 'bring',
      key: `bring:${group.id}:${brought}${apart ? ':done' : ''}`,
      at,
      title: BRING.title(involved, group.name),
      groups: [group],
      tables: involved,
      moves: found.map(({ name, modules }, i) => ({
        n: i + 1,
        text: BRING.step(name, modules, found.length > 1),
        moves: [],
      })),
      modules: found.reduce((sum, x) => sum + x.modules, 0),
      blocked: 0,
      occupied: [],
      records,
      done,
      used,
      late: !done && now !== null && now > at,
      in: !done && now !== null && now <= at ? at - now : null,
    };
  });
}

/** The preparation of the room, done once service has started. */
function preparation(service, sim, now) {
  const done = now !== null && now >= service;
  return {
    kind: 'setup',
    at: service,
    title: done ? 'Sala preparata' : 'Prepara la sala',
    detail: `Prima dell’apertura, ${hhmm(toMinutes(sim.open))}`,
    groups: [],
    tables: [],
    moves: [],
    modules: 0,
    blocked: 0,
    occupied: [],
    records: [],
    done,
    late: false,
    in: done || now === null ? null : service - now,
  };
}

const first = (e) => e.groups[0] ?? { arrival: Infinity, id: Infinity };
const inOrder = (a, b) =>
  a.at - b.at ||
  // A table from storage is in the room before what is done with it.
  (b.kind === 'bring') - (a.kind === 'bring') ||
  first(a).arrival - first(b).arrival ||
  first(a).id - first(b).id ||
  byNumber(a.tables[0] ?? '', b.tables[0] ?? '');

/**
 * The list of the moves of an evening, in time order.
 * @param {object[]} tables table records, with s, e and done
 * @param {object[]} reservations
 * @param {object} env as for analyze
 * @param {{open:string,reset:number|string}} sim
 * @param {{now:number|null,moves?:{at:number,from:number[],to:number[]}[]}} options
 *   moves: those of a checkEvening of the same evening, when the caller has
 *   one; the check is run here otherwise
 * @returns {MoveEntry[]}
 */
export function movesList(tables, reservations, env, sim, { now, moves }) {
  const all = moves ?? checkEvening(tables, reservations, env, sim, { stock: null, maxMoves: null }).moves;
  const byId = new Map(reservations.map((r) => [r.id, r]));
  // As for checkEvening: service starts at the opening or with the first group.
  const service = Math.min(
    toMinutes(sim.open),
    ...tables.map((t) => (byId.has(t.p) && interval(byId.get(t.p), sim)?.from) || Infinity),
  );
  const minute =
    now === null ? null : minuteOf(eveningOf(tables, reservations, env, sim), { at: now, now, moves: all });
  const context = { tables, names: tableNames(tables, env), byId, sim, env, now, minute };
  // Also the minutes when something should move and nothing can.
  const cuts = moments(tables)
    .slice(1)
    .map((span) => span.from);
  const setups = cuts
    .filter((at) => at >= service)
    .flatMap((at) =>
      setUps(
        at,
        all.filter((m) => m.at === at),
        tables,
      ).map((set) => entryOf(set, at, context)),
    )
    // A set-up that makes no table has nothing "Fatto" could be written on.
    .filter((entry) => entry.records.length > 0);
  const entries = [...setups, ...bringing(context, setups)].sort(inOrder);
  // What the check moves before service is part of preparing the room.
  return tables.length ? [preparation(service, sim, now), ...entries] : entries;
}
