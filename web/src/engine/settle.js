// The check in full of one place of a reshaped table: which modules slide into it,
// what they leave behind, and whether the evening still works.
import { analyze } from '../checks/analyze.js';
import { rdist } from '../core/geometry.js';
import { changed, movesBetween, pair, seatedAt } from '../evening/moves.js';
import { standsAt } from '../evening/timeline.js';
import { seatGap } from '../plan/rules.js';
import { footprintGap } from '../tables/geom.js';
import { chairZones, modulesOf, rectOf } from '../tables/shape.js';
import { COST, cornerKey, cornersOf, cover, sourcesFor } from './places.js';

const placeOf = (u) => cornerKey([u.x, u.y]);

/** A module left over from `source`: a free table where it was. */
const leftOver = ([x, y], source, t) => ({
  x,
  y,
  sh: 'I',
  k: 1,
  a: 0,
  rot: (source.rot || 0) % 2,
  mir: 0,
  h: [...source.h],
  in: 1,
  p: null,
  s: t,
});

/** A module or a chair of one comes closer to the table than tables may stand. */
function tooNear(table, others, { chair }, gap) {
  const outline = (t) => [...modulesOf(t), ...chairZones(t, chair)];
  const own = outline(table);
  const box = rectOf(table);
  return others.some((u) => rdist(box, rectOf(u)) < gap + 2 * chair && footprintGap(own, outline(u)) < gap - 0.01);
}

/** Whether the modules left over raise a warning where they stay, or leave the table short of seats. */
function faulty(table, rest, around, { env, counter }) {
  const margin = seatGap(env.p) + 2 * env.p.chair;
  const changed = [table, ...rest].map(rectOf);
  const near = around.filter((u) => changed.some((r) => rdist(r, rectOf(u)) <= margin));
  counter.n += COST.check;
  const { V } = analyze([...near, ...rest, table], env, true);
  return V.slice(near.length).some((v) => v.length);
}

/**
 * The records with the table at this place, or null when the modules cannot
 * slide there or what they leave is in the way. `spend` takes one of the tries.
 */
export function settle(place, turns, moment, state, spend) {
  const { tables, group, env, limits, counter } = state;
  const { t, free, byKey } = moment;
  const turn = turns[place.turn];
  counter.n += COST.settle;
  const { used, rest } = cover(place, turn, byKey);
  const options = sourcesFor(rest, used, free, rest.length ? moment.reaches : null);
  const taken = options && pair(options.map((o) => o.map(([, i]) => i)));
  if (!taken || taken.size < rest.length) return null;

  const sources = [...used, ...taken.keys()];
  const involved = new Set(sources.map((i) => free[i].table));
  const gone = new Set(sources);
  const left = free.filter((m, i) => involved.has(m.table) && !gone.has(i)).map((m) => leftOver(m.at, m.table, t));
  const table = { ...turn.probe, x: place.x, y: place.y, h: [...turn.probe.h], p: group.id, s: t };
  // Everything that stands at some time from t to the end of the evening.
  const around = tables.filter((u) => !involved.has(u) && (u.e ?? Infinity) > t);
  const nearby = [...left, ...around.filter((u) => moment.usable.has(u))];
  if (tooNear(table, nearby, env.p, seatGap(env.p))) return null;
  // The table keeps its distance, so the same modules left over fail the same way again.
  const remains = left.map(placeOf).join(' ');
  if (moment.bad.has(remains) || !spend()) return null;
  if (left.length && faulty(table, left, around, state)) {
    moment.bad.add(remains);
    return null;
  }
  const kept = tables.flatMap((u) => (!involved.has(u) ? [u] : u.s === t ? [] : [{ ...u, e: t }]));
  const out = [...kept, table, ...left];
  // The whole minute, as the judge of the evening sees it: also the modules that
  // had just slid in, when the table takes them, are moves of this group.
  const { before, fp } = moment.seated();
  counter.n += COST.moves;
  const after = out.filter((u) => standsAt(u, t));
  const { moves, blocked } = movesBetween(before, after, fp, env);
  if (blocked) return null;
  const own = new Set(cornersOf(table).map(cornerKey));
  if (moves.filter((m) => own.has(cornerKey(m.to))).length > (limits.maxMoves ?? Infinity)) return null;
  return blocksLater(out, t, state) ? null : out;
}

/**
 * Whether a change of the tables while the group is seated, already planned for
 * others, can no longer be made with the group in the way.
 */
function blocksLater(out, t, state) {
  const { tables, group, env, timeOf, counter } = state;
  const around = (records, at) => [
    records.filter((u) => (u.s ?? -Infinity) < at && (u.e ?? Infinity) >= at),
    records.filter((u) => standsAt(u, at)),
  ];
  const stuck = ([before, after], at) => {
    counter.n += COST.moves;
    return movesBetween(before, after, seatedAt(before, at, timeOf, env), env).blocked;
  };
  const changes = new Set(out.flatMap((u) => [u.s, u.e]));
  return [...changes].some((at) => {
    if (!(at > t && at >= group.from && at < group.ready)) return false;
    const [before, after] = around(out, at);
    counter.n += COST.record;
    // Where no module changes place there is nothing to block.
    if (!changed(before, after).length && !changed(after, before).length) return false;
    const blocked = stuck([before, after], at);
    return blocked > 0 && blocked > stuck(around(tables, at), at);
  });
}
