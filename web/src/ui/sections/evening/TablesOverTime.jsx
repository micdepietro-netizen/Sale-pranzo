// A line for each table, with its groups along the evening.
import { hhmm } from '../../../core/format.js';
import { peopleText } from '../../plan/labels.js';
import { useBox } from './useBox.js';

const CLASSES = ['saletta', 'rettangolare', 'quadrata'];
/** An hour closer than this to the chosen time is not written. */
const CLEAR = 36;
const LABEL = 34;

/** rows: {id, room, bars: {id?, from, to, people, name}[]}[]; late: of lateTables at the minute. */
export function TablesOverTime({ rows, from, to, now, late }) {
  const [ref, { w }] = useBox();
  const span = Math.max(1, to - from);
  const part = (t) => (t - from) / span;
  const percent = (f) => (f * 100).toFixed(2) + '%';
  const x = (t) => LABEL + part(t) * (w - LABEL);
  // The chosen time stays inside at the end, see evening.css.
  const chosen = Math.min(x(now), w - 22);
  // Larger text takes more room along the axis.
  const text = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;
  const hours = [];
  const step = ((w - LABEL) * 60) / span < CLEAR * text ? 120 : 60;
  for (let t = Math.ceil(from / 60) * 60; t <= to; t += step)
    // An hour at the very end would be cut.
    if (Math.abs(x(t) - chosen) >= CLEAR * text && x(t) <= w - (CLEAR / 2) * text) hours.push(t);
  return (
    <div class="times" ref={ref} style={{ '--label': LABEL + 'px', '--at': part(now) }}>
      <div class="times-axis" aria-hidden="true">
        {hours.map((t) => (
          <span key={t} style={{ '--at': part(t) }}>
            {hhmm(t)}
          </span>
        ))}
        <b>{hhmm(now)}</b>
      </div>
      <div class="times-rows">
        <ul aria-label="Tavoli nel tempo">
          {rows.map(({ id, room, bars }) => (
            <li key={id} class={CLASSES[room]}>
              <b>{id}</b>
              <div>
                {bars.map((bar) => {
                  const when = `dalle ${hhmm(bar.from)} alle ${hhmm(bar.to)}`;
                  // Past its time and not gone: still there, as red as on the plan.
                  const over = late.some((s) => s.name === id && s.who.id === bar.id);
                  const state = over ? 'late' : now < bar.from ? 'next' : now >= bar.to ? 'past' : 'now';
                  return (
                    <span
                      key={bar.id ?? bar.from}
                      class={'bar ' + state}
                      title={`${bar.name} · ${peopleText(bar.people)}, ${when}`}
                      style={{
                        left: percent(part(bar.from)),
                        width: `calc(${percent((bar.to - bar.from) / span)} - 2px)`,
                      }}
                    >
                      <b>{bar.people}</b>
                      {/* A name of a few letters stays in a narrow bar, see evening.css. */}
                      <span class={bar.name.length > 3 ? 'who' : 'who brief'}>
                        <span> {bar.name}</span>
                      </span>
                      <i class="sr-only">
                        , {when}
                        {over && ', in ritardo'}
                      </i>
                    </span>
                  );
                })}
              </div>
            </li>
          ))}
        </ul>
        <div class="times-now" aria-hidden="true" />
      </div>
    </div>
  );
}
