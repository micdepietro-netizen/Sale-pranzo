// What Pianta draws at the minute shown: the tables standing then, and on each
// what it is doing. An evening with nothing about the time draws them all.
import { hhmm } from '../../core/format.js';
import { tableStates } from '../../evening/states.js';
import { geometry } from '../../tables/geom.js';
import { placeKey } from '../../tables/shape.js';
import { ctx, env } from '../context.js';
import { eveningNow, isTimed, presentMinute, shownMinute } from '../moment.js';
import { groupName, peopleText, seatsText } from './labels.js';
import { press } from './pointer.js';

let built;
/**
 * A dragged table keeps what it was doing until it is let go: who sits where
 * does not change under the finger, and the frame is short of time.
 */
const underFinger = (at, now) =>
  press.peek() === 'drag' &&
  built.at === at &&
  built.now === now &&
  built.records.length === ctx.S.tables.length &&
  built.records.every((t, i) => t === ctx.S.tables[i]);

/** tableStates of the evening on screen at the minute shown, or null when it is not timed. */
export function statesAt(at = shownMinute()) {
  const { S, version } = ctx;
  if (!isTimed(S)) return null;
  const now = presentMinute();
  const key = `${version} ${at} ${now}`;
  if (built?.S === S && (built.key === key || underFinger(at, now))) return built.states;
  const states = tableStates(S.tables, S.res, env(), S.sim, { at, now, evening: eveningNow() });
  built = { S, key, at, now, states, records: [...S.tables] };
  return states;
}

const measured = new WeakMap();
/**
 * ctx.A.g with the chairs the records of `indexes` have standing together, as
 * they do at the minute shown. Without tables used in turn it is ctx.A.g.
 */
export function floorGeometry(indexes) {
  const { S, A } = ctx;
  if (!indexes || !S.tables.some((t) => t.s !== undefined || t.e !== undefined)) return A.g;
  if (!measured.has(A)) measured.set(A, new Map());
  const key = indexes.join();
  if (!measured.get(A).has(key)) {
    const found = geometry(
      indexes.map((i) => S.tables[i]),
      env(),
    );
    const all = [...A.g];
    indexes.forEach((i, k) => (all[i] = { ...found[k], id: A.g[i].id }));
    measured.get(A).set(key, all);
  }
  return measured.get(A).get(key);
}

/** The indexes of the tables on the floor at the minute shown, or null for all of them. */
export const standing = () => statesAt()?.map((s) => s.i) ?? null;

/** The states of the tables whose group is past its time at the minute: the red ones. */
export const lateTables = (at) => (statesAt(at) ?? []).filter((s) => s.state === 'late');

/** The records on the floor at the minute shown. */
export function floorTables() {
  const indexes = standing();
  return indexes ? indexes.map((i) => ctx.S.tables[i]) : ctx.S.tables;
}

/**
 * The text and the look of one table, as Plan draws it. divided: the records
 * its group has on the floor. With full, people and seats are both written also
 * when they are equal, as on paper.
 */
function drawn(state, g, table, divided, full) {
  const { name: id, state: doing, who, next } = state;
  const seats = seatsText(g.n);
  const text = { id, count: seats, group: '', part: '', locked: !!table.lock };
  const locked = table.lock ? ', fisso' : '';
  if (doing === 'reset') {
    const single = g.m.length === 1;
    return {
      reset: true,
      text: { ...text, id: single ? id : 'riassetto', count: '', say: `${id}, riassetto${locked}` },
    };
  }
  if (!who) {
    const later = next ? `, occupato dalle ${hhmm(next.at)}` : '';
    const group = next ? `alle ${hhmm(next.at)}` : '';
    return { free: true, text: { ...text, group, say: `${id}, ${seats}, libero${later}${locked}` } };
  }
  const name = groupName(who.name);
  const people = peopleText(who.people);
  const part = divided.length > 1 ? `${divided.indexOf(table) + 1}/${divided.length}` : '';
  if (doing === 'expected') {
    return {
      free: true,
      text: { ...text, group: name, part, say: `${id}, ${seats}, attesi ${name}, ${people}${locked}` },
    };
  }
  const late = doing === 'late';
  const count = !full && +who.people === g.n ? String(g.n) : `${who.people}/${g.n}`;
  const size = +who.people === g.n ? [people] : [people, seats];
  const say = [id, name, ...size, part, late && 'in ritardo', table.lock && 'fisso'].filter(Boolean).join(', ');
  return { late, text: { ...text, count, group: name, part, say } };
}

/** What Plan draws for these states, one entry for each record: null for those not on the floor. */
function drawAll(states, full) {
  const { S } = ctx;
  const live = new Array(S.tables.length).fill(null);
  const groups = new Map();
  for (const s of states) {
    if (!s.who) continue;
    if (!groups.has(s.who.id)) groups.set(s.who.id, []);
    groups.get(s.who.id).push(S.tables[s.i]);
  }
  const g = floorGeometry(states.map((s) => s.i));
  for (const s of states) live[s.i] = drawn(s, g[s.i], S.tables[s.i], groups.get(s.who?.id) ?? [], full);
  return live;
}

/**
 * One entry for each record of the evening: null when it is not on the floor at
 * the minute, else what Plan draws. null when the evening is not timed.
 * Serata, which keeps its time within the evening, says which minute.
 */
export function drawnNow(at) {
  const states = statesAt(at);
  return states && drawAll(states);
}

/**
 * The same for the sheet, which is read later too: a group still to come is
 * drawn at its table when nobody is there before it. A group gone, or that never
 * came, is not. who: the id of the group drawn on each record, for the list.
 */
export function drawnOnPaper() {
  const found = statesAt();
  if (!found) return null;
  const { tables } = ctx.S;
  const own = ({ i, next }) => tables.some((t) => t.p === next.id && placeKey(t) === placeKey(tables[i]));
  const states = found.map((s) => {
    if (s.state === 'expected') return { ...s, state: 'seated' };
    return s.state === 'free' && s.next && own(s) ? { ...s, state: 'seated', who: s.next } : s;
  });
  return { indexes: states.map((s) => s.i), live: drawAll(states, true), who: states.map((s) => s.who?.id ?? null) };
}
