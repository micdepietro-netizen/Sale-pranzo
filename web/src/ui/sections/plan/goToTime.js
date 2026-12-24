// A problem of another moment: the time goes where its tables stand.
import { toMinutes } from '../../../core/format.js';
import { ctx } from '../../context.js';
import { choose, shownMinute } from '../../moment.js';

/** live as of useFloor(); indexes are those of the tables a problem is about. */
export function goToTime(live, indexes) {
  if (!live) return;
  const { tables, sim } = ctx.S;
  const name = (i) => ctx.A.g[i].id;
  // A table with another record of the same place on the floor is in sight.
  const away = indexes.filter((i) => !live[i] && !indexes.some((j) => live[j] && name(j) === name(i)));
  if (!away.length) return;
  // When the last of them is set up, if that is still to come, or else just
  // before the first one goes.
  const later = away.map((i) => tables[i].s).filter((s) => s !== undefined && s > shownMinute());
  const at = later.length ? Math.max(...later) : Math.min(...away.map((i) => tables[i].e ?? Infinity)) - 5;
  if (Number.isFinite(at)) choose(Math.max(at, toMinutes(sim.open) || 0));
}
