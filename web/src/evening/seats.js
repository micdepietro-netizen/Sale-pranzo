// The chairs of an evening with tables used in turn. A record is judged only
// among those standing with it: one of another time takes no chair away.
import { geometry } from '../tables/geom.js';
import { interval, moments, standsAt } from './timeline.js';

/**
 * geometry() of each record at its own minute: when its group sits down there,
 * or else when it is set up. Names are not to be read from it.
 * @param {object[]} tables table records, with optional s and e
 * @param {(id:number)=>object|undefined} resById
 * @param {object} env as for analyze
 * @param {{open:string,reset:number|string}} sim
 * @returns {object[]} by index of `tables`
 */
export function seatedGeometry(tables, resById, env, sim) {
  const spans = moments(tables);
  const judged = [];
  return tables.map((t) => {
    const group = resById(t.p);
    const from = group && interval(group, sim)?.from;
    const at = from !== undefined && standsAt(t, from) ? from : (t.s ?? -Infinity);
    const k = spans.findIndex((span) => span.from <= at && at < span.to);
    judged[k] ??= geometry(
      spans[k].idx.map((i) => tables[i]),
      env,
    );
    return judged[k][spans[k].idx.indexOf(tables.indexOf(t))];
  });
}
