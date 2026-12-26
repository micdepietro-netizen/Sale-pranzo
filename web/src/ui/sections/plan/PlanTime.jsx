// The chart of Pianta: it opens from the time in the capsule and chooses it.
import { useMemo } from 'preact/hooks';
import { chartSpan, seatedOver } from '../../../evening/states.js';
import { ROOMS } from '../../../plan/rooms.js';
import { ctx, env } from '../../context.js';
import { eveningNow, presentMinute, shownMinute } from '../../moment.js';
import { ChartCard } from '../evening/ChartCard.jsx';

/** People of each room through the evening, as TimeChart reads them, and at `at`. */
function useSeries(from, to, at) {
  const now = presentMinute();
  const evening = eveningNow();
  const people = (minutes) => seatedOver(ctx.S.tables, ctx.S.res, env(), ctx.S.sim, { minutes, now, evening });
  const sampled = useMemo(() => {
    const minutes = [];
    for (let t = from; t < to; t += 5) minutes.push(t);
    minutes.push(to);
    return { minutes, rooms: people(minutes) };
  }, [evening, now, from, to]);
  const [here] = people([at]);
  const inside = Math.min(to, Math.max(from, at));
  const series = ROOMS.map((_, room) => {
    // One entry for every minute: TimeChart takes the highest of them all.
    const list = new Array(to - from + 1).fill(0);
    sampled.minutes.forEach((t, i) => (list[t - from] = sampled.rooms[i][room]));
    if (inside === at) list[at - from] = here[room];
    return { room, people: list };
  });
  return { series, seated: here.reduce((a, b) => a + b, 0), inside };
}

/**
 * version changes when the tables or the reservations have: nothing else here
 * says so, and the chart would not be drawn again.
 */
export function PlanTime() {
  const { sim } = ctx.S;
  const at = shownMinute();
  const { from, to } = chartSpan(eveningNow(), sim, presentMinute());
  const { series, seated, inside } = useSeries(from, to, at);
  return (
    <ChartCard
      series={series}
      from={from}
      to={to}
      now={inside}
      get={shownMinute}
      label="Ora mostrata"
      extra=" plan-time"
    >
      <span class="sr-only">
        {seated} {seated === 1 ? 'seduto' : 'seduti'}
      </span>
    </ChartCard>
  );
}
