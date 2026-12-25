// The records of a plan of the engine as the evening takes them.
import { resById } from '../context.js';
import { setGroup } from '../../tables/sides.js';

/**
 * Copies, each id once: a table used twice may come back with the same id on
 * both records, and a shared evening keeps one table for each id.
 */
export function recordsOf(tables) {
  const ids = new Set();
  return tables.map((table) => {
    const t = structuredClone(table);
    if (t.id && ids.has(t.id)) delete t.id;
    ids.add(t.id);
    if (t.p != null && !resById(t.p)) {
      setGroup(t, null);
    }
    return t;
  });
}
