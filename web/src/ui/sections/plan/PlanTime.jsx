// The chart of Pianta: it opens from the time in the capsule and chooses it.
import { useMemo } from 'preact/hooks';
import { eveningMinutes, hhmm, toMinutes } from '../../../core/format.js';
import { seatedOver } from '../../../evening/states.js';
import { ROOMS } from '../../../plan/rooms.js';
import { useGlass } from '../../controls/glass.js';
import { Icon } from '../../controls/Icon.jsx';
import { ctx, env } from '../../context.js';
import { choose, eveningNow, followPresent, pickedMinute, presentMinute, shownMinute } from '../../moment.js';
import { timeOpen } from '../../view.js';
import { TimeChart } from '../evening/TimeChart.jsx';
import { usePlay } from '../evening/usePlay.js';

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
export function PlanTime({ strip }) {
  const glass = useGlass();
  const { sim } = ctx.S;
  const from = toMinutes(sim.open) || 0;
  const to = Math.max(from + 60, eveningMinutes(sim.close, from) || from);
  const at = shownMinute();
  const present = presentMinute();
  const { series, seated, inside } = useSeries(from, to, at);
  const [playing, toggle, hold] = usePlay(from, to, shownMinute, choose);
  return (
    <div
      class="glass sheet plan-time"
      role="group"
      aria-label="Ora mostrata"
      style={strip ? { width: strip + 'px' } : undefined}
      ref={glass}
    >
      <header>
        <p>
          <b>{hhmm(at)}</b>
          <span>
            {seated} {seated === 1 ? 'seduto' : 'seduti'}
          </span>
        </p>
        {present !== null && pickedMinute() !== null && (
          <button type="button" class="now" onClick={followPresent}>
            <Icon name="rotate-ccw" />
            Adesso, {hhmm(present)}
          </button>
        )}
        <button type="button" class="close" aria-label="Chiudi" onClick={() => (timeOpen.value = false)}>
          <Icon name="x" />
        </button>
      </header>
      <div class="plan-time-chart">
        <button type="button" class="play" aria-label={playing ? 'Pausa' : 'Avvia animazione'} onClick={toggle}>
          <Icon name={playing ? 'pause' : 'play'} />
        </button>
        <TimeChart series={series} from={from} to={to} now={inside} onChange={choose} onHold={hold} />
      </div>
    </div>
  );
}
