// The moves of the evening on screen, and what "Fatto" writes.
import { movesList } from '../../../evening/movelist.js';
import { ctx, env, rememberList } from '../../context.js';
import { presentMinute } from '../../moment.js';

let built;
/** movesList of the evening on screen, worked out once for each change and minute. */
export function movesNow() {
  const { S, version } = ctx;
  const now = presentMinute();
  if (built?.S !== S || built.version !== version || built.now !== now) {
    const list = movesList(S.tables, S.res, env(), { ...S.sim, now }, { now });
    built = { S, version, now, list };
  }
  return built.list;
}

// The time of a row from storage follows the arrival of its group: not part of its key.
export const keyOf = (entry) => `${entry.kind === 'bring' ? entry.kind : entry.at}:${entry.records.join()}`;

/** What "Fatto" writes on the records of the entry. */
const markOf = (entry) => (entry.kind === 'bring' ? 'carried' : 'done');

/** The departures written by "Fatto" here, so that taking it back takes them back too. */
const sentAway = new Map();

/**
 * Writes the move as done and, at the present minute, marks as gone the groups
 * still at its tables: one step for "Annulla".
 */
export function markDone(entry) {
  const now = presentMinute();
  const shown = rememberList();
  const records = new Set(entry.records);
  const mark = markOf(entry);
  // Read from the entry, made before done is written: a move done has no occupants.
  const gone = new Set(now === null ? [] : entry.occupied.map((o) => o.id));
  const left = [];
  ctx.S.tables = ctx.S.tables.map((t, i) => (records.has(i) ? { ...t, [mark]: true } : t));
  ctx.S.res = ctx.S.res.map((r) => {
    if (!gone.has(r.id) || r.left != null || now < r.arr) return r;
    left.push([r.id, now]);
    return { ...r, left: now };
  });
  sentAway.set(keyOf(entry), left);
  ctx.refresh();
  shown();
}

export function takeBack(entry) {
  const shown = rememberList();
  const records = new Set(entry.records);
  const left = new Map(sentAway.get(keyOf(entry)));
  sentAway.delete(keyOf(entry));
  ctx.S.tables = ctx.S.tables.map((t, i) => {
    if (!records.has(i)) return t;
    const rest = { ...t };
    delete rest[markOf(entry)];
    return rest;
  });
  ctx.S.res = ctx.S.res.map((r) => {
    if (!left.has(r.id) || r.left !== left.get(r.id)) return r;
    const rest = { ...r };
    delete rest.left;
    return rest;
  });
  ctx.refresh();
  shown();
}
