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

// A row from storage has its own: its time and records change while it is the same row.
export const keyOf = (entry) => entry.key ?? `${entry.at}:${entry.records.join()}`;

/** What "Fatto" writes on the records of the entry. */
const markOf = (entry) => (entry.kind === 'bring' ? 'carried' : 'done');

// A group sent away by "Fatto" keeps in sentBy which set-up sent it.
const placeOf = ({ x, y }) => `${x},${y}`;
const placesOf = (entry) => entry.records.map((i) => placeOf(ctx.S.tables[i]));
const groupsAt = (entry) => entry.records.flatMap((i) => ctx.S.tables[i].p ?? []).map((p) => `g${p}`);
const sentMark = (entry, left) => ['move', entry.at, left, ...placesOf(entry), ...groupsAt(entry)].join('|');

/**
 * Tells the groups the entry sent away: by the place of its tables, or, when one
 * was dragged since, by the group they are for, unless another set-up of that
 * minute stands at the places noted.
 */
function sentFrom(entry) {
  if (entry.kind === 'bring') return () => false;
  const places = new Set(placesOf(entry));
  const groups = new Set(groupsAt(entry));
  const taken = new Set(ctx.S.tables.filter((t, i) => t.s === entry.at && !entry.records.includes(i)).map(placeOf));
  return (r) => {
    const [kind, at, left, ...own] = String(r.sentBy).split('|');
    if (kind !== 'move' || +at !== entry.at || +left !== r.left) return false;
    return own.some((x) => places.has(x)) || (!own.some((x) => taken.has(x)) && own.some((x) => groups.has(x)));
  };
}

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
  // A row from storage sends nobody away.
  const sentBy = gone.size ? sentMark(entry, now) : undefined;
  ctx.S.tables = ctx.S.tables.map((t, i) => (records.has(i) ? { ...t, [mark]: true } : t));
  ctx.S.res = ctx.S.res.map((r) => {
    if (!gone.has(r.id) || r.left != null || now < r.arr) return r;
    return { ...r, left: now, sentBy };
  });
  ctx.refresh();
  shown();
}

export function takeBack(entry) {
  const shown = rememberList();
  const records = new Set(entry.records);
  const sent = sentFrom(entry);
  ctx.S.tables = ctx.S.tables.map((t, i) => {
    if (!records.has(i)) return t;
    const rest = { ...t };
    delete rest[markOf(entry)];
    return rest;
  });
  ctx.S.res = ctx.S.res.map((r) => {
    if (!sent(r)) return r;
    const rest = { ...r };
    delete rest.left;
    delete rest.sentBy;
    return rest;
  });
  ctx.refresh();
  shown();
}
