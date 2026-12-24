// What Serata shows of a timed evening: the plan as it really is at each minute,
// in the shape data.js gives for the others, so that the views draw both alike.
import { decimal, eveningMinutes, hhmm, toMinutes } from '../../../core/format.js';
import { ROOMS } from '../../../plan/rooms.js';
import { peopleAt, recordsOf } from '../../../evening/groups.js';
import { seatedOver, tableStates } from '../../../evening/states.js';
import { interval, standsAt } from '../../../evening/timeline.js';
import { geometry } from '../../../tables/geom.js';
import { groupName, peopleText } from '../../plan/labels.js';

const number = (name) => +name.slice(1);
const count = (r) => Math.max(1, +r.p || 1);
const total = (list) => list.reduce((sum, r) => sum + count(r), 0);

/** The opening and the end of the chart, as the simulation of the others counts them. */
function bounds(sim, times) {
  const open = toMinutes(sim.open);
  const close = toMinutes(sim.close) < open ? toMinutes(sim.close) + 1440 : toMinutes(sim.close);
  const last = eveningMinutes(sim.last, open);
  return { from: open, to: Math.max(close, Number.isNaN(last) ? close : last + 30, ...times) };
}

/** A row for each table name, with the groups that use it. */
function rowsOf({ tables, res }, geometry, evening, sim) {
  const byId = new Map(res.map((r) => [r.id, r]));
  const rows = new Map();
  tables.forEach((t, i) => {
    const room = geometry[i].r;
    if (room < 0) return;
    const name = evening.nameOf(t);
    if (!rows.has(name)) rows.set(name, { id: name, room, groups: new Map() });
    const r = byId.get(t.p);
    const time = r && interval(r, sim);
    if (!time) return;
    // A group that changes table during its stay has a part of it on each.
    const others = evening.own(t.p);
    const from = others.some((o) => (o.e ?? Infinity) <= (t.s ?? -Infinity)) ? Math.max(time.from, t.s) : time.from;
    const to = others.some((o) => (o.s ?? -Infinity) >= (t.e ?? Infinity)) ? Math.min(time.to, t.e) : time.to;
    if (to <= from) return;
    // Arrived, not gone and past its time: there until marked gone, whatever the bar ends at.
    const here = sim.now != null && r.arr != null && r.left == null && time.to <= sim.now;
    const groups = rows.get(name).groups;
    const bar = groups.get(r.id);
    if (bar) {
      bar.from = Math.min(bar.from, from);
      bar.to = Math.max(bar.to, to);
    } else {
      groups.set(r.id, {
        id: r.id,
        from,
        to,
        people: peopleAt(t, r, recordsOf(r.id, others, from)),
        name: groupName(r.n),
        here,
      });
    }
  });
  return [...rows.values()]
    .sort((a, b) => a.room - b.room || number(a.id) - number(b.id))
    .map(({ id, room, groups }) => ({ id, room, bars: [...groups.values()].sort((a, b) => a.from - b.from) }));
}

/**
 * @param {{tables:object[],res:object[],sim:object}} state
 * @param {{r:number,n:number}[]} geometry of the tables
 * @param {object} evening of eveningOf for the same state
 * @param {{now:number|null}} options the present minute, or null on another day
 */
export function realData(state, geometry, evening, { now }) {
  const { tables, res } = state;
  const sim = { ...state.sim, now };
  const rows = rowsOf(state, geometry, evening, sim);
  const { from, to } = bounds(
    sim,
    rows.flatMap((row) => row.bars.map((b) => b.to)),
  );
  const minutes = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const people = seatedOver(tables, res, evening.env, state.sim, { minutes, now, evening });
  const series = ROOMS.map((_, room) => ({ room, people: people.map((rooms) => rooms[room]) }));
  const seated = people.map((rooms) => rooms.reduce((sum, n) => sum + n, 0));
  return { from, to, series, rows, seated, evening, now };
}

/** The table every 30 minutes: the share of the tables standing that have a group. */
export function realHalfHours(data, state, geometry) {
  const { evening, now } = data;
  const rows = [];
  for (let at = data.from; at <= data.to; at += 30) {
    const states = tableStates(state.tables, state.res, evening.env, state.sim, { at, now, evening });
    const share = ROOMS.map((_, room) => {
      const own = states.filter((s) => geometry[s.i].r === room);
      const busy = own.filter((s) => s.state === 'seated' || s.state === 'late').length;
      return Math.round(own.length ? (busy / own.length) * 100 : 0) + '%';
    });
    rows.push({ time: hhmm(at), rooms: share, seated: data.seated[at - data.from] });
  }
  return rows;
}

/** The most seats on the floor at once: tables used in turn count once. */
function seatsAtOnce(tables, env) {
  const cuts = new Set([-Infinity, ...tables.flatMap((t) => (t.s === undefined ? [] : [t.s]))]);
  return Math.max(
    0,
    ...[...cuts].map((at) =>
      geometry(
        tables.filter((t) => standsAt(t, at)),
        env,
      ).reduce((sum, g) => sum + (g.r >= 0 ? g.n : 0), 0),
    ),
  );
}

/** The most groups named one by one. */
const NAMED = 3;

/** The groups without a table, with their time. One who left without sitting is not among them. */
function without(res, seated, sim) {
  const groups = res.filter((r) => !seated.has(r.id) && r.left == null);
  if (!groups.length) return { label: 'Senza tavolo', value: 'nessuno' };
  const open = toMinutes(sim.open);
  const lines = groups.map((r) => {
    const at = eveningMinutes(r.t, open);
    return Number.isNaN(at) ? `${groupName(r.n)}, senza orario` : `${groupName(r.n)} alle ${hhmm(at)}`;
  });
  const rest = lines.length - NAMED;
  if (rest > 0) lines.splice(NAMED, rest, rest === 1 ? 'e un altro' : `e altri ${rest}`);
  return {
    label: 'Senza tavolo',
    value:
      rest > 0
        ? `${groups.length} gruppi, ${peopleText(total(groups)).replace(' ', '\u00a0')}`
        : peopleText(total(groups)),
    note: lines.join('\n'),
    problem: true,
  };
}

/** "Com'è andata" of a timed evening, one entry for each line. */
export function realNumbers(data, { tables, res, sim }) {
  const ids = new Set(tables.map((t) => t.p));
  const served = res.filter((r) => ids.has(r.id));
  const seats = seatsAtOnce(tables, data.evening.env);
  const peak = Math.max(0, ...data.seated);
  return [
    { label: 'Gruppi con un tavolo', value: `${served.length} su ${res.length}` },
    { label: 'Persone con un tavolo', value: String(total(served)) },
    without(res, ids, sim),
    {
      label: 'Picco',
      value: peopleText(peak),
      ...(peak && { note: 'alle ' + hhmm(data.from + data.seated.indexOf(peak)) }),
    },
    { label: 'Persone per posto', value: seats ? decimal(total(served) / seats, 2) : '-' },
  ];
}
