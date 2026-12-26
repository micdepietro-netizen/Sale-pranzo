// What an evening keeps besides plan, list, zones, doors, party and merge: its
// date, its limits and every setting that changes the layout. One list, used by
// saved evenings, the shared document and "Annulla". Values that come from
// outside are checked: a bad one counts as missing.
import { readTime } from '../reservations/model.js';
import { cleanSeats } from '../tables/sides.js';

const number =
  (min, max, whole = false) =>
  (v) => {
    if (typeof v !== 'number' && !(typeof v === 'string' && v.trim())) return undefined;
    const n = +v;
    return n >= min && n <= max && (!whole || Number.isInteger(n)) ? n : undefined;
  };

const length = number(0, 500);
const oneOf =
  (...values) =>
  (v) =>
    values.includes(v) ? v : undefined;
const time = (v) => (typeof v === 'string' ? (readTime(v) ?? undefined) : undefined);
const order = (v) => (typeof v === 'string' && /^(?!.*(.).*\1)[QRS]{3}$/.test(v) ? v : undefined);

/** 'YYYY-MM-DD' of a day that exists. */
function day(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(v)) return undefined;
  const ms = Date.parse(v + 'T00:00:00Z');
  return !Number.isNaN(ms) && new Date(ms).toISOString().startsWith(v) ? v : undefined;
}

/** [name, part of the state that holds it, check]. */
const ENTRIES = [
  ['date', 'sim', day],
  ['stock', 'sim', number(0, 999, true)],
  ['maxMoves', 'sim', number(0, 99, true)],
  ...['chair', 'seat', 'side', 'wallc', 'main', 'frow', 'fside'].map((k) => [k, 'p', length]),
  ['comfort', 'p', oneOf('compatto', 'comodo')],
  ['rows', 'p', oneOf(true, false)],
  ['order', 'sim', order],
  ['reset', 'sim', number(0, 240)],
  ['open', 'sim', time],
  ['last', 'sim', time],
  ['close', 'sim', time],
];

export const ENTRY_KEYS = ENTRIES.map(([k]) => k);

/**
 * Entries whose "none" is the missing value. A missing stock is not one: the
 * number of tables is always needed, so it has only not been given yet.
 */
export const CLEARABLE = ['date'];

/** Entries that are always written by whoever writes any. */
const ALWAYS = ['chair', 'seat', 'comfort', 'rows'];

/**
 * Whether flat (a saved evening, the settings of a shared one) was written with
 * the entries, not before evenings had them. Only then does a missing date mean none;
 * otherwise it means "not known".
 */
export const complete = (flat) =>
  ENTRIES.every(([k, , check]) => !ALWAYS.includes(k) || check(flat?.[k]) !== undefined);

/** The value of an entry written in flat, or undefined. */
export const entryOf = (flat, key) => ENTRIES.find(([k]) => k === key)?.[2](flat?.[key]);

/** The entries of a state, flat: {date, stock, chair, ...}, missing ones left out. */
export function readEntries(s) {
  const out = {};
  for (const [key, part, check] of ENTRIES) {
    const v = check(s[part]?.[key]);
    if (v !== undefined) out[key] = v;
  }
  return out;
}

/**
 * Puts back the value of initial where an entry of a saved state is bad or
 * missing; drops it where initial has none.
 */
export function repairEntries(s, initial) {
  for (const [key, part, check] of ENTRIES) {
    if (check(s[part]?.[key]) !== undefined) continue;
    const target = (s[part] ||= {});
    if (initial[part][key] === undefined) delete target[key];
    else target[key] = initial[part][key];
  }
}

/**
 * Writes in the state the entries that flat has; of those it has not, drops the
 * ones in clear and keeps the others. True when a setting of p changed.
 */
export function writeEntries(s, flat, clear = []) {
  let rooms = false;
  for (const [key, part, check] of ENTRIES) {
    const v = check(flat[key]);
    if (v === undefined && !clear.includes(key)) continue;
    const target = (s[part] ||= {});
    if (check(target[key]) === v) continue;
    if (v === undefined) delete target[key];
    else target[key] = v;
    if (part === 'p') rooms = true;
  }
  return rooms;
}

// Minutes on the scale of an evening, past 1440 after midnight.
const minute = number(0, 2879);

function cleanPair(object, first, second, valid = () => true) {
  for (const k of [first, second]) if (k in object && minute(object[k]) !== object[k]) delete object[k];
  if (first in object && second in object && !valid(object[first], object[second])) {
    delete object[first];
    delete object[second];
  }
  return object;
}

/**
 * A table's set up (s) and take down (e) minutes, and done: true when the
 * setting up at s has been carried out. Whoever changes s must drop done. A
 * table from storage has the minute it was asked for (brought), and carried:
 * true once it is in the room. Bad values are dropped, and done without s. The
 * seats chosen by hand too, see cleanSeats.
 */
export function cleanTable(t) {
  cleanPair(t, 's', 'e', (s, e) => s < e);
  if ('done' in t && !(t.done === true && 's' in t)) delete t.done;
  if ('brought' in t && minute(t.brought) !== t.brought) delete t.brought;
  if ('carried' in t && !(t.carried === true && 'brought' in t)) delete t.carried;
  return cleanSeats(t);
}

/**
 * A reservation's actual arrival and departure: bad ones are dropped, and a
 * departure before the arrival.
 */
export function cleanReservation(r) {
  cleanPair(r, 'arr', 'left');
  if (r.left < r.arr) delete r.left;
  // Who sent the group away goes with the departure it wrote.
  if ('sentBy' in r && !('left' in r)) delete r.sentBy;
  return r;
}
