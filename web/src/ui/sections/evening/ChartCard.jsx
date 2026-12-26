// The card of the chart, in Pianta and in Serata: play and the people seated
// through the evening.
import { useGlass } from '../../controls/glass.js';
import { Icon } from '../../controls/Icon.jsx';
import { choose, pickedMinute, presentMinute } from '../../moment.js';
import { TimeChart } from './TimeChart.jsx';
import { usePlay } from './usePlay.js';

/** get() is the minute on screen, for the animation, and now the one marked. */
export function ChartCard({ series, from, to, now, get, label, extra = '', children }) {
  const glass = useGlass();
  const [playing, toggle, hold] = usePlay(from, to, get, choose);
  return (
    <div class={'glass sheet evening-chart' + extra} role="group" aria-label={label} ref={glass}>
      {children}
      <button type="button" class="play" aria-label={playing ? 'Pausa' : 'Avvia animazione'} onClick={toggle}>
        <Icon name={playing ? 'pause' : 'play'} />
      </button>
      <TimeChart
        series={series}
        from={from}
        to={to}
        now={now}
        present={presentMinute()}
        following={pickedMinute() === null}
        // null is the present as drawn: the clock may have gone on since.
        onChange={(t) => choose(t ?? presentMinute())}
        onHold={hold}
      />
    </div>
  );
}
