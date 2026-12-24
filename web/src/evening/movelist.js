// The list of the moves of an evening: one entry for each set-up during service,
// after one for the preparation of the room. The moves are those of
// checkEvening; here they are gathered and named.
import { hhmm, toMinutes } from '../core/format.js';
import { modulesOf } from '../tables/shape.js';
import { checkEvening } from './check.js';
import { nameOf } from './groups.js';
import { eveningNames } from './names.js';
import { numbered } from './sentences.js';
import { interval, standsAt } from './timeline.js';

/**
 * @typedef {object} MoveEntry
 * @property {'setup'|'join'|'split'|'move'|'place'} kind setup: the room is
 *   prepared; join, split: fewer or more tables after; move: tables pass from
 *   one to another; place: whole tables go elsewhere
 * @property {number} at          minute of the set-up; for setup the start of service
 * @property {string} title
 * @property {string} [detail]    only for setup
 * @property {{id:number,name:string,people:number,arrival:number}[]} groups whom it is for
 * @property {string[]} tables    names of the tables involved, before and after
 * @property {{n:number,from:number[],to:number[],text:string}[]} moves one per module
 * @property {number[]} records   indexes of the records on which "Fatto" writes done
 * @property {boolean} done
 * @property {boolean} late       its minute is past and it is not done
 * @property {number|null} in     minutes left, while it is neither done nor late
 */

const corners = (t) => modulesOf(t).map(([x, y]) => [x, y]);
const holds = (t, [x, y]) => corners(t).some(([a, b]) => a === x && b === y);

const list = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} e ${words.at(-1)}`);
const unique = (items) => [...new Set(items)];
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
 * The moves of one minute, split into independent set-ups: tables that trade
 * modules, or stand on each other's, belong to the same one.
 * @returns {{moves:object[],olds:object[],news:object[]}[]}
 */
function setUps(at, moves, tables) {
  const before = tables.filter((t) => standsAt(t, at - 1));
  const after = tables.filter((t) => standsAt(t, at));
  const links = moves.map((move) => ({
    move,
    old: before.find((t) => holds(t, move.from)),
    made: after.find((t) => holds(t, move.to)),
  }));
  const parent = new Map();
  const root = (t) => (parent.has(t) ? root(parent.get(t)) : t);
  const join = (a, b) => root(a) !== root(b) && parent.set(root(a), root(b));
  links.forEach(({ old, made }) => join(old, made));
  const ended = before.filter((t) => t.e === at);
  const started = after.filter((t) => t.s === at);
  for (const old of ended) {
    for (const made of started) if (corners(old).some((c) => holds(made, c))) join(old, made);
  }
  return unique(links.map((x) => root(x.old))).map((key) => ({
    moves: links.filter((x) => root(x.old) === key),
    olds: ended.filter((t) => root(t) === key),
    news: started.filter((t) => root(t) === key),
    after,
  }));
}

function kindOf({ moves, olds, news }) {
  if (news.length !== olds.length) return news.length < olds.length ? 'join' : 'split';
  const modules = news.flatMap(corners).length;
  return modules === moves.length ? 'place' : 'move';
}

/** The tables whose modules end up on more than one: all of them when none does. */
function takenApart({ moves, olds, news }) {
  const apart = olds.filter((old) => {
    const reached = corners(old).map((c) => {
      const to = moves.find((x) => String(x.move.from) === String(c))?.move.to ?? c;
      return news.find((t) => holds(t, to));
    });
    return unique(reached.filter(Boolean)).length > 1;
  });
  return apart.length ? apart : olds;
}

/** One set-up of service as an entry of the list. */
function entryOf(set, at, { tables, names, byId, sim, now }) {
  const nameAt = (t) => names[tables.indexOf(t)];
  const kind = kindOf(set);
  const standing = set.after.map(nameAt);
  const placed = new Map(
    set.news.map((t) => [t, corners(t).filter((c) => !set.moves.some((x) => String(x.move.to) === String(c)))]),
  );
  const moves = numbered(
    set.moves.map(({ move, old, made }) => ({
      ...move,
      source: nameAt(old),
      dest: nameAt(made),
      single: modulesOf(old).length === 1,
      stays: standing.includes(nameAt(old)),
      placed: placed.get(made),
    })),
  );
  let groups = groupsOf(set.news, byId, sim);
  // Free tables move to make room for who sits down now.
  if (!groups.length) {
    groups = groupsOf(
      tables.filter((t) => t.s === at),
      byId,
      sim,
    ).slice(0, 1);
  }
  const sources = unique(set.moves.map((x) => nameAt(x.old)));
  const about = { join: set.olds.map(nameAt), split: takenApart(set).map(nameAt), move: sources, place: sources }[kind];
  const verb = { join: 'Unisci', split: 'Separa', move: 'Sposta', place: 'Sposta' }[kind];
  const whom = groups.length ? ` per ${list(groups.map((g) => g.name))}` : '';
  const records = set.news.map((t) => tables.indexOf(t));
  const done = set.news.every((t) => t.done);
  return {
    kind,
    at,
    title: `${verb} ${list(unique(about).sort(byNumber))}${whom}`,
    groups,
    tables: unique([...set.olds, ...set.news].map(nameAt)).sort(byNumber),
    moves,
    records,
    done,
    late: !done && now !== null && now > at,
    in: !done && now !== null && now <= at ? at - now : null,
  };
}

/** The preparation of the room, done once service has started. */
function preparation(service, sim, now) {
  const done = now !== null && now >= service;
  return {
    kind: 'setup',
    at: service,
    title: done ? 'Sala preparata' : 'Prepara la sala',
    detail: `Prima dell'apertura, ${hhmm(toMinutes(sim.open))}`,
    groups: [],
    tables: [],
    moves: [],
    records: [],
    done,
    late: false,
    in: done || now === null ? null : service - now,
  };
}

const first = (e) => e.groups[0] ?? { arrival: Infinity, id: Infinity };
const inOrder = (a, b) =>
  a.at - b.at ||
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
  const context = { tables, names: eveningNames(tables, env), byId, sim, now };
  const entries = unique(all.map((m) => m.at))
    .filter((at) => at >= service)
    .flatMap((at) =>
      setUps(
        at,
        all.filter((m) => m.at === at),
        tables,
      ).map((set) => entryOf(set, at, context)),
    )
    .sort(inOrder);
  // What the check moves before service is part of preparing the room.
  return tables.length ? [preparation(service, sim, now), ...entries] : entries;
}
