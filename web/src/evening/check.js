// The single judge of an evening: every check at every moment. Warnings are in
// Italian because they are shown to people.
import { analyze } from '../checks/analyze.js';
import { hhmm, toMinutes } from '../core/format.js';
import { formKey, modulesOf } from '../tables/shape.js';
import { movesBetween, seatedAt } from './moves.js';
import { after, overruns, presence } from './now.js';
import { interval, moments, standsAt } from './timeline.js';

/** The checks that depend only on where the tables are, kept in layouts. */
function layoutOf(list, env, layouts) {
  // analyze reads nothing else of a table, its group apart: equal keys give equal geometry.
  const layout = list.map(formKey).join();
  if (!layouts.has(layout)) {
    const free = list.map((t) => ({ ...t, p: null }));
    const own = analyze(free, env, true).V;
    const full = analyze(free, env);
    layouts.set(layout, { msgs: full.msgs, more: full.V.map((v, i) => v.slice(own[i].length)) });
  }
  return { layout, ...layouts.get(layout) };
}

/**
 * Fills layouts for the evening a moment at a time, so that a page can draw in
 * between; checkEvening with the same layouts then has little left to do.
 */
export function* layoutsAhead(tables, env, layouts) {
  for (const span of moments(tables)) {
    layoutOf(
      span.idx.map((i) => tables[i]),
      env,
      layouts,
    );
    yield;
  }
}

/** A line of analyze with the names of `list` where it names another table. */
export function renamed(line, geometry, names) {
  return line.replace(/(?<= (?:verso|a) )[SRQ]\d+$/, (id) => names[geometry.findIndex((g) => g.id === id)] ?? id);
}

/**
 * analyze for one evening. The checks on the grid depend only on where the
 * tables are, so they run once per layout of the room; the light checks run
 * once per layout and seated groups. A table's texts are the light ones,
 * followed by those only the full run adds. layouts keeps what was found for
 * each layout, and may serve other calls with the same env.
 * @returns {(list:object[])=>{g:object[],V:string[][],msgs:string[]}}
 */
function judge(env, layouts) {
  const seatings = new Map();
  return (list) => {
    const { layout, msgs, more } = layoutOf(list, env, layouts);
    const seating = layout + JSON.stringify(list.map((t) => t.p));
    if (!seatings.has(seating)) seatings.set(seating, analyze(list, env, true));
    const { g, V } = seatings.get(seating);
    return { g, V: V.map((v, i) => [...v, ...more[i]]), msgs };
  };
}

/** The first group, by id, among those of `list` whose table starts at minute `at`. */
function firstStarting(list, at, groups) {
  const ids = list.filter((t) => t.s === at && groups.has(t.p)).map((t) => t.p);
  return groups.get(ids.sort((a, b) => a - b)[0]);
}

/** The group of the record a slide arrives in, if it has one. */
function destination(move, after, groups) {
  const arrival = after.find((t) => modulesOf(t).some(([x, y]) => x === move.to[0] && y === move.to[1]));
  return groups.get(arrival.p);
}

/** A record as analyze must see it during a span: free unless its group holds it then. */
function heldIn(t, span, groups) {
  const time = groups.get(t.p)?.time;
  return !time || (span.from < time.ready && time.from < span.to) ? t : { ...t, p: null };
}

/**
 * Checks the tables of a whole evening.
 * @param {object[]} tables table records, with optional s and e
 * @param {{id:number,n:string,t?:string,d?:number|string,arr?:number,left?:number}[]} reservations
 * @param {{p:object,floor:object,zones:number[][],resById:(id:number)=>object|undefined}} env as for analyze
 * @param {{open:string,reset:number|string}} sim
 * @param {{stock:number|null,maxMoves:number|null}} limits null means no limit
 * @param {Map<string,object>} [layouts] the layouts already analysed, filled
 *   here: the same one may be passed again as long as env does not change, apart
 *   from resById
 * @param {{names?:string[],dueOnly?:boolean}} [options] names: the name of each
 *   record for the whole evening, by index, in place of its place among those of
 *   a moment; with them a group waiting for a table still taken, once due or
 *   there, is told by that table. dueOnly: before that, a wait that only the
 *   overstay makes is not told
 * @returns {{warnings:string[],general:string[],byTable:string[][],waits?:{text:string,i:number}[],moves:{at:number,from:number[],to:number[]}[],moments:{from:number,to:number,idx:number[]}[]}}
 *   general holds the warnings that name no table: analyze's general messages and
 *   the stock, time and move texts. byTable holds, for each record by index, only the texts analyze gives it, without
 *   the table name. waits, only with names and when there are any: the texts of the groups waiting,
 *   each with the index of the record still taken.
 */
export function checkEvening(tables, reservations, env, sim, limits, layouts = new Map(), { names, dueOnly } = {}) {
  const warnings = new Set();
  const general = new Set();
  const say = (text) => {
    warnings.add(text);
    general.add(text);
  };
  const byId = new Map(reservations.map((r) => [r.id, r]));
  // Late and not marked arrived, a group sits down now, or was to have left by
  // now: its table is asked for from then; `booked` is the time it is told with.
  const sitting = (r) => {
    const time = interval(r, sim);
    if (!time) return time;
    const late = r.arr == null && sim.now > time.from;
    return { ...time, booked: time.from, from: late ? Math.min(sim.now, time.to) : time.from };
  };
  const groups = new Map(
    reservations.map((r) => [r.id, { id: r.id, name: r.n, time: sitting(r), sat: r.arr != null || r.left != null }]),
  );
  const spans = moments(tables);
  const standing = spans.map((span) => span.idx.map((i) => tables[i]));

  const byTable = tables.map(() => new Set());
  const analysed = judge(env, layouts);
  let used = 0;
  spans.forEach((span, k) => {
    const list = standing[k].map((t) => heldIn(t, span, groups));
    const { g, V, msgs } = analysed(list);
    msgs.forEach(say);
    const here = names && span.idx.map((i) => names[i]);
    V.forEach((v, i) =>
      v.forEach((line) => {
        const m = here ? renamed(line, g, here) : line;
        warnings.add(`${here ? here[i] : g[i].id}: ${m}`);
        byTable[span.idx[i]].add(m);
      }),
    );
    used = Math.max(
      used,
      list.reduce((n, t) => n + modulesOf(t).length, 0),
    );
  });
  if (limits.stock != null && used > limits.stock) {
    say(`Servono ${used} tavoli da 80 × 80, ne avete ${limits.stock}`);
  }

  // A group that stays past its estimate keeps the table: the one not ready is the next.
  const late = overruns(tables, reservations, env, sim);
  const waits = [];
  // The minute the page tells at: a table ready by then is not one to wait for.
  // The engine passes no names, and reads these words as without it.
  const now = names ? (sim.now ?? -Infinity) : -Infinity;
  // With names, who waits for a table still taken and is due or there is told so below.
  const booked = (id) => interval({ ...byId.get(id), arr: undefined }, sim).from;
  const waiting = new Set(
    [...late.waits.keys()].filter((id) => names && (byId.get(id).arr != null || sim.now >= booked(id))),
  );
  // Gone, by its mark or by the clock: it waits for nothing.
  const gone = (id) => now > -Infinity && presence(byId.get(id), sim, now) === 'gone';
  // Marked arrived it sits at its table: only its record starts later, the same table already stands there empty.
  const already = (t, { id }) =>
    byId.get(id).arr != null &&
    tables.some((u) => u !== t && formKey(u) === formKey(t) && standsAt(u, now) && (!byId.has(u.p) || gone(u.p)));
  const notReady = ({ name, time, id }) =>
    !waiting.has(id) && !gone(id) && say(`${name}: il suo tavolo non è pronto alle ${hhmm(time.booked)}`);
  for (const t of tables) {
    const group = groups.get(t.p);
    if (!group?.time) continue;
    const { from, ready } = group.time;
    // Stated as what must hold, so that a time that is not a number fails it.
    if (!((t.s ?? -Infinity) <= Math.max(from, now))) {
      if (!already(t, group)) notReady(group);
    } else if (!late.handed.has(t) && !((t.e ?? Infinity) >= ready)) {
      // A group that has sat down has its table: those that may not are the next ones.
      if (!group.sat) notReady(group);
      else {
        // Still at the table now, so a next group marked as arrived is waiting for it.
        const still = sim.now != null && byId.get(t.p).left == null;
        for (const next of after(tables, t, byId, env, sim, still).next) {
          // Left, and ready again by now: nothing to wait for.
          if (next.from < ready && (still || !(now >= ready))) notReady(groups.get(next.id));
        }
      }
    }
  }
  for (const [id, t] of late.waits) {
    if (waiting.has(id)) {
      if (gone(id)) continue;
      const i = tables.indexOf(t);
      const text = `${names[i]}: ${byId.get(id).n} attende, prenotazione ${hhmm(booked(id))}`;
      say(text);
      waits.push({ text, i });
    } else if (!dueOnly || booked(id) < interval(byId.get(t.p), { ...sim, now: null }).ready) {
      notReady(groups.get(id));
    }
  }

  // The room is being set up until it opens or the first group sits down: nothing
  // limits what is carried where.
  const service = Math.min(toMinutes(sim.open), ...tables.map((t) => groups.get(t.p)?.time?.from ?? Infinity));
  const moves = [];
  // Slides of each group over the whole evening, and the minute they passed the limit.
  const slides = new Map();
  for (let k = 1; k < spans.length; k++) {
    const at = spans[k].from;
    const before = standing[k - 1];
    const after = standing[k];
    // Only what already stands can be in the way: nobody sits at a table not yet set up.
    const occupied = seatedAt(before, at, (p) => groups.get(p)?.time, env);
    const change = movesBetween(before, after, occupied, env);
    moves.push(...change.moves.map((move) => ({ at, ...move })));
    if (at < service) continue;
    // Free tables move only to make room for a table that starts now.
    const starting = firstStarting(after, at, groups);
    if (change.blocked || (change.moves.length && !starting)) {
      say(`Alle ${hhmm(at)}: un tavolo non può arrivare al suo posto`);
    }
    for (const move of change.moves) {
      const group = destination(move, after, groups) ?? starting;
      if (!group) continue;
      const total = slides.get(group) ?? { n: 0 };
      total.n++;
      if (limits.maxMoves != null && total.n > limits.maxMoves) total.over ??= at;
      slides.set(group, total);
    }
  }
  for (const [group, { n, over }] of slides) {
    if (over !== undefined) {
      say(`Alle ${hhmm(over)}: servono ${n} spostamenti per ${group.name}, il limite è ${limits.maxMoves}`);
    }
  }
  return {
    warnings: [...warnings],
    general: [...general],
    byTable: byTable.map((texts) => [...texts]),
    ...(waits.length && { waits }),
    moves,
    moments: spans,
  };
}
