// The set-ups of one minute: which records are taken apart and which set up in
// their place, and what becomes of their modules.
import { modulesOf } from '../tables/shape.js';
import { changed, distance2, MAX_SLIDE, pair } from './moves.js';
import { standsAt } from './timeline.js';

export const corners = (t) => modulesOf(t).map(([x, y]) => [x, y]);
export const holds = (t, [x, y]) => corners(t).some(([a, b]) => a === x && b === y);
export const unique = (items) => [...new Set(items)];

/**
 * The modules that change place between two sets of records, paired as
 * movesBetween pairs them, without looking at the way.
 * @returns {{from:number[],to:number[]}[]}
 */
export function pairedMoves(before, after) {
  const from = changed(before, after);
  const to = changed(after, before);
  const options = to.map((d) =>
    [...from.keys()]
      .filter((s) => distance2(from[s], d) <= MAX_SLIDE ** 2)
      .sort((a, b) => distance2(from[a], d) - distance2(from[b], d)),
  );
  return [...pair(options)].sort((a, b) => a[1] - b[1]).map(([s, d]) => ({ from: from[s], to: to[d] }));
}

const covers = (a, b) =>
  modulesOf(a).some(([x, y, w, h]) => modulesOf(b).some(([u, v]) => Math.abs(x - u) < w && Math.abs(y - v) < h));

/**
 * The moves of minute `at`, split into independent set-ups: tables that trade
 * modules, or stand on each other's floor, belong to the same one. Those whose
 * modules cannot all get there are one too.
 * @returns {{moves:object[],olds:object[],news:object[],blocked:number,after:object[]}[]}
 */
export function setUps(at, moves, tables) {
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
    for (const made of started) if (covers(old, made)) join(old, made);
  }
  // Modules that leave and do not arrive, or arrive from nowhere.
  const moved = new Set(moves.flatMap((m) => [`from ${m.from}`, `to ${m.to}`]));
  const lost = changed(before, after).filter((c) => !moved.has(`from ${c}`));
  const found = changed(after, before).filter((c) => !moved.has(`to ${c}`));
  const astray = [
    ...ended.filter((t) => lost.some((c) => holds(t, c))),
    ...started.filter((t) => found.some((c) => holds(t, c))),
  ];
  astray.forEach((t) => join(t, astray[0]));
  return unique([...links.map((x) => x.old), ...astray].map(root)).map((key) => {
    const mine = (list) => list.filter((p) => astray.some((t) => root(t) === key && holds(t, p))).length;
    return {
      moves: links.filter((x) => root(x.old) === key),
      olds: ended.filter((t) => root(t) === key),
      news: started.filter((t) => root(t) === key),
      blocked: Math.max(mine(lost), mine(found)),
      after,
    };
  });
}

/** The records set up that the modules of `old` end up on. */
function reached(old, { moves, news }) {
  const found = corners(old).map((c) => {
    const to = moves.find((x) => String(x.move.from) === String(c))?.move.to ?? c;
    return news.find((t) => holds(t, to));
  });
  return unique(found.filter(Boolean));
}

/** The tables whose modules end up on more than one: all of them when none does. */
export function takenApart(set) {
  const apart = set.olds.filter((old) => reached(old, set).length > 1);
  return apart.length ? apart : set.olds;
}

export function kindOf({ moves, olds, news }) {
  if (news.length !== olds.length) return news.length < olds.length ? 'join' : 'split';
  const modules = news.flatMap(corners).length;
  return modules === moves.length ? 'place' : 'move';
}

/** The records the set-up is for: the parts of a split, else those that receive a module. */
export function servedBy(set) {
  if (kindOf(set) === 'split') return unique(takenApart(set).flatMap((old) => reached(old, set)));
  return set.news.filter((t) => set.moves.some((x) => x.made === t));
}

/** Which side of `from` the point `to` lies, as the plan is drawn. */
function side(from, to) {
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  if (!dx && !dy) return '';
  if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? ' a destra' : ' a sinistra';
  return dy > 0 ? ' in basso' : ' in alto';
}

const middle = (points) => [0, 1].map((k) => points.reduce((sum, p) => sum + p[k], 0) / points.length);

/**
 * A sentence for each part that stays where it was and changes name.
 * @param {(t:object)=>string} nameAt
 */
export function renamed({ moves, olds, news }, nameAt) {
  return news.flatMap((made) => {
    const kept = corners(made).filter(
      (c) => !moves.some((x) => String(x.move.to) === String(c)) && olds.some((old) => holds(old, c)),
    );
    const from = olds.filter((old) => kept.some((c) => holds(old, c)));
    const name = nameAt(made);
    if (!kept.length || from.map(nameAt).includes(name)) return [];
    // Seen from the part that keeps the old name, when there is one.
    const others = news.filter((t) => t !== made && from.map(nameAt).includes(nameAt(t)));
    const where = side(middle((others.length ? others : from).flatMap(corners)), middle(kept));
    const n = kept.length;
    return n > 1 ? `I ${n} tavoli rimasti${where} diventano ${name}.` : `Il tavolo rimasto${where} diventa ${name}.`;
  });
}
