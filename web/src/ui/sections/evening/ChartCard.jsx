// The card of the chart, in Pianta and in Serata: play, under it the way back to
// now, and the people seated through the evening.
import { hhmm } from '../../../core/format.js';
import { useGlass } from '../../controls/glass.js';
import { Icon } from '../../controls/Icon.jsx';
import { choose, followPresent, pickedMinute, presentMinute } from '../../moment.js';
import { TimeChart } from './TimeChart.jsx';
import { usePlay } from './usePlay.js';

/** get() is the minute on screen, for the animation, and now the one marked. */
export function ChartCard({ series, from, to, now, get, label, extra = '', children }) {
  const glass = useGlass();
  const [playing, toggle, hold] = usePlay(from, to, get, choose);
  const present = presentMinute();
  return (
    <div class={'glass sheet evening-chart' + extra} role="group" aria-label={label} ref={glass}>
      {children}
      {/* As high with one key as with two: play does not move. */}
      <div class="chart-keys">
        <button type="button" class="play" aria-label={playing ? 'Pausa' : 'Avvia animazione'} onClick={toggle}>
          <Icon name={playing ? 'pause' : 'play'} />
        </button>
        {present !== null && pickedMinute() !== null && (
          <button
            type="button"
            class="time-back"
            aria-label={'Torna ad adesso, ' + hhmm(present)}
            onClick={followPresent}
          >
            <Icon name="rotate-ccw" />
            <small>{hhmm(present)}</small>
          </button>
        )}
      </div>
      <TimeChart series={series} from={from} to={to} now={now} onChange={choose} onHold={hold} />
    </div>
  );
}
