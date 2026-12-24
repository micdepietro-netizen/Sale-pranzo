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
  const away = indexes.find((i) => !live[i] && !indexes.some((j) => live[j] && name(j) === name(i)));
  if (away === undefined) return;
  const { s, e } = tables[away];
  // When it is set up, if that is still to come, or else just before it goes.
  const at = s !== undefined && s > shownMinute() ? s : (e ?? Infinity) - 5;
  if (Number.isFinite(at)) choose(Math.max(at, toMinutes(sim.open) || 0));
}
