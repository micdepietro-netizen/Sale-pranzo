// What a move looks like on the plan: the tables it makes, the modules to carry
// and their way. Plain data, in centimetres.
import { standsAt } from '../../../evening/timeline.js';
import { MODULE, modulesOf } from '../../../tables/shape.js';

/** A shift shorter than this gets no arrow: the sentence says it. */
const SHORTEST = MODULE / 2;

const holds = (t, [x, y]) => modulesOf(t).some(([a, b]) => a === x && b === y);

/**
 * @param {object} entry of movesList
 * @param {object[]} tables the records of the evening
 * @param {(t:object)=>string} nameOf the name of a record for the evening
 */
export function moveShapes(entry, tables, nameOf) {
  const made = entry.records.map((i) => tables[i]).filter(Boolean);
  const steps = entry.moves.flatMap(({ n, moves }) => moves.map((m) => ({ n, ...m })));
  const carried = steps.map(({ n, from, to }) => {
    const old = tables.find((t) => standsAt(t, entry.at - 1) && holds(t, from));
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    return { n, from, to, name: old ? nameOf(old) : '', arrow: length >= SHORTEST };
  });
  const corners = [
    ...made.flatMap((t) => modulesOf(t).map(([x, y]) => [x, y])),
    ...carried.flatMap(({ from, to }) => [from, to]),
  ];
  if (!corners.length) return { made, carried, box: null };
  const [x, y] = [0, 1].map((k) => Math.min(...corners.map((c) => c[k])));
  const [right, bottom] = [0, 1].map((k) => Math.max(...corners.map((c) => c[k])) + MODULE);
  return { made, carried, box: [x, y, right - x, bottom - y] };
}

/** Where a module to be put stays free of the label of its table. */
export function labelBox(modules, carried) {
  const arriving = new Set(carried.map(({ to }) => String(to)));
  const staying = modules.filter(([x, y]) => !arriving.has(String([x, y])));
  const list = staying.length ? staying : modules;
  const x = Math.min(...list.map((m) => m[0]));
  const y = Math.min(...list.map((m) => m[1]));
  return [x, y, Math.max(...list.map((m) => m[0])) + MODULE - x, Math.max(...list.map((m) => m[1])) + MODULE - y];
}
