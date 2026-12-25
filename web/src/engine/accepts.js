// Which lists one question of fitGroup accepts, within its ceiling of checks, and
// what the work of a question costs.
import { analyze } from '../checks/analyze.js';
import { checkEvening } from '../evening/check.js';
import { moments } from '../evening/timeline.js';
import { formKey, placeKey } from '../tables/shape.js';
import { newWarnings, textsOf } from './judge.js';

// Lists checked in full for one question: an edit that changes what is asked of
// the heads can need 20 of them.
export const CHECKS = 30;
// Work charged besides the positions tried, about a microsecond a unit here: for
// a list checked (as the search charges it, prove.js), for the tables of one
// moment analysed and for a set of empty rooms built.
export const CHECK_WORK = 20000;
export const ANALYZE_WORK = 5000;
export const SPACE_WORK = 5000;

/**
 * Whether checkEvening gives no warning for a list that the evening without the
 * group did not have already. That evening is checked only when it is needed.
 * With `added`, for a list with new tables, one that cuts an aisle is refused
 * after looking at the tables of its first moment, without a full check. At most
 * `most` lists are checked in full; after these every list is refused.
 */
export function judge(base, others, env, sim, limits, most = CHECKS, layouts = new Map()) {
  let known = null;
  let left = most;
  const check = (list, reservations) => checkEvening(list, reservations, env, sim, limits, layouts);
  // By place: the records of a table change from one list to another.
  const textsByPlace = (tables, byTable) => {
    const out = new Map();
    tables.forEach((t, i) => {
      out.set(placeKey(t), new Set([...(out.get(placeKey(t)) ?? []), ...textsOf(byTable[i])]));
    });
    return out;
  };
  // The tables of one moment, all free, and what analyze says of the room with them.
  const standing = (tables, { idx }) => idx.map((i) => ({ ...tables[i], p: null }));
  let analyses = 0;
  const messages = (list) => {
    analyses++;
    return analyze(list, env).msgs;
  };
  let usual = null;
  // Once for each layout of the room: analyze reads nothing else of free tables.
  const usually = () => {
    const layouts = new Map(
      moments(base)
        .map((moment) => standing(base, moment))
        .map((l) => [l.map(formKey).join(), l]),
    );
    return new Set([...layouts.values()].flatMap(messages));
  };
  // Those messages are among the general ones of the full check: one that the
  // evening without the group never has is enough to refuse.
  const cuts = (tables) => {
    const msgs = messages(standing(tables, moments(tables)[0]));
    if (!msgs.length) return false;
    usual ??= usually();
    return msgs.some((m) => !usual.has(m));
  };
  const accepts = (tables, reservations, added) => {
    if (!left || (added && cuts(tables))) return false;
    left--;
    const now = check(tables, reservations);
    if (!now.warnings.length) return true;
    if (!known) {
      const before = check(base, others);
      known = { before, places: textsByPlace(base, before.byTable) };
    }
    const { records, general } = newWarnings(now, known.before, (i) => known.places.get(placeKey(tables[i])));
    return !records.length && !general;
  };
  let before = 0;
  accepts.checked = () => before + most - left;
  // The same ceiling again, for another time of the same question (times.js).
  accepts.renew = () => {
    before += most - left;
    left = most;
  };
  accepts.analysed = () => analyses;
  return accepts;
}
