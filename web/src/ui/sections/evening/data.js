// What Serata shows, as plain data taken from the queue simulation. Nothing
// else in the section knows about it, so another engine can feed the section.
import { decimal, eveningMinutes, hhmm } from '../../../core/format.js';
import { ROOMS } from '../../../plan/rooms.js';
import { groupName, peopleText } from '../../plan/labels.js';
import { summary } from '../../../sim/evening.js';

const number = (id) => +id.slice(1);

/**
 * rows are the tables of the rooms; index is their place in the list of tables.
 * series, seated, waiting and occupancy have a value for each minute from
 * `from` to `to`.
 */
export function eveningData(sim, tables, geometry, res) {
  const length = sim.cov.length;
  const series = ROOMS.map((_, room) => ({ room, people: new Array(length).fill(0) }));
  sim.out.forEach((o, k) => {
    if (o?.s === undefined) return;
    const people = Math.max(1, +res[k].p || 1);
    for (let t = o.s; t < o.e && t - sim.open < length; t++) series[o.room].people[t - sim.open] += people;
  });
  const rows = tables
    .map((_, index) => ({ index, id: geometry[index].id, room: geometry[index].r }))
    .filter((row) => row.room >= 0)
    .sort((a, b) => a.room - b.room || number(a.id) - number(b.id))
    .map((row) => ({
      ...row,
      bars: sim.use[row.index].map((u) => ({ from: u.s, to: u.e, people: u.p, name: groupName(res[u.k]?.n) })),
    }));
  return {
    from: sim.open,
    to: sim.close,
    reset: sim.reset,
    tables: tables.length,
    series,
    rows,
    seated: sim.cov,
    waiting: sim.waitL,
    occupancy: sim.occ,
  };
}

/** The evening at one minute: the totals, and what each table of the list is doing. */
export function momentAt(data, now) {
  const tables = Array.from({ length: data.tables }, () => ({ state: 'free' }));
  for (const { index, bars } of data.rows) {
    const bar = bars.find((b) => now >= b.from && now < b.to + data.reset);
    if (bar)
      tables[index] = now < bar.to ? { state: 'seated', people: bar.people, name: bar.name } : { state: 'reset' };
  }
  const i = now - data.from;
  return { seated: data.seated[i] || 0, waiting: data.waiting[i] || 0, tables };
}

const people = (list) => list.reduce((sum, r) => sum + Math.max(1, +r.p || 1), 0);

/** The most lost groups named one by one. */
const NAMED = 3;

/** The groups left without a table, with when they arrived and why. */
function lost(sim, res) {
  const groups = res.map((r, k) => ({ ...r, why: sim.out[k]?.lost })).filter((r) => r.why);
  if (!groups.length) return { label: 'Gruppi persi', value: 'nessuno' };
  const lines = groups.map(
    (r) => `${groupName(r.n)} alle ${hhmm(Math.max(sim.open, eveningMinutes(r.t, sim.open)))}, ${r.why}`,
  );
  const rest = lines.length - NAMED;
  if (rest > 0) lines.splice(NAMED, rest, rest === 1 ? 'e un altro' : `e altri ${rest}`);
  return {
    label: groups.length === 1 ? 'Gruppo perso' : 'Gruppi persi',
    // A long value breaks after the groups, never between a number and its word.
    value:
      rest > 0
        ? `${groups.length}\u00a0gruppi, ${peopleText(people(groups)).replace(' ', '\u00a0')}`
        : peopleText(people(groups)),
    note: lines.join('\n'),
    problem: true,
  };
}

/** "Com'è andata", one entry for each line. */
export function numbers(sim, res, seats) {
  const total = summary(sim, res, seats);
  return [
    { label: 'Gruppi serviti', value: `${total.served} su ${res.length}` },
    { label: 'Persone servite', value: String(total.peopleServed) },
    lost(sim, res),
    { label: 'Attesa media', value: `${Math.round(total.avgWait)} min` },
    { label: 'Picco', value: peopleText(total.peak), ...(total.peak && { note: 'alle ' + hhmm(total.peakAt) }) },
    { label: 'Persone per posto', value: total.turnover === null ? '-' : decimal(total.turnover, 2) },
  ];
}

export function halfHours(data) {
  const rows = [];
  for (let t = data.from; t <= data.to; t += 30) {
    const i = t - data.from;
    rows.push({
      time: hhmm(t),
      rooms: data.occupancy.map((a) => Math.round(a[i]) + '%'),
      seated: data.seated[i],
      waiting: data.waiting[i],
    });
  }
  return rows;
}
