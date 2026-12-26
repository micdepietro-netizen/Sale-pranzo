// People seated through the evening, stacked by room. It is also the control of
// the time. It draws only what it is given.
import { useEffect, useRef } from 'preact/hooks';
import { hhmm } from '../../../core/format.js';
import { ROOMS } from '../../../plan/rooms.js';
import { useBox } from './useBox.js';

const STEP = 5;
/** Room for the handle at both ends, and for the hours under the baseline. */
const SIDE = 10;
const FOOT = 18;
/** An hour closer than this to the handle is not written. */
const CLEAR = 20;
/** The room of an hour under the chart: with less, some are left out. */
const HOUR = 36;
const KEYS = { ArrowLeft: -STEP, ArrowDown: -STEP, ArrowRight: STEP, ArrowUp: STEP, PageDown: -30, PageUp: 30 };
const CLASSES = ['saletta', 'rettangolare', 'quadrata'];
/**
 * The line catches the present minute within CATCH pixels of it; up to REACH the
 * scale is a little tighter, so no step next to the present is lost.
 */
const CATCH = 8;
const REACH = 4 * CATCH;

/**
 * series has, for each room, the people at every minute from `from` to `to`.
 * onChange gets a time on a step of 5 minutes, one of the two ends, or null for
 * present. With present before or after the chart it is past the end on its
 * side: a finger or an arrow that goes beyond that end gets it, and following
 * says it is what is shown.
 * onHold says when a finger or a mouse takes the handle, and lets it go.
 */
export function TimeChart({ series, from, to, now, present, following, onChange, onHold }) {
  const [ref, { w, h }] = useBox();
  const frame = useRef(0);
  const wanted = useRef(null);
  const change = useRef(onChange);
  change.current = onChange;
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const span = Math.max(1, to - from);
  const x = (t) => SIDE + ((t - from) / span) * (w - 2 * SIDE);
  const base = h - FOOT;
  // The stack, from the floor up.
  const stacked = [];
  series.reduce((under, { room, people }) => {
    const top = people.map((n, i) => n + (under[i] || 0));
    stacked.push({ room, top });
    return top;
  }, []);
  const most = Math.max(1, ...(stacked.at(-1)?.top ?? []));
  const y = (n) => base - (n / most) * (base - 4);
  const area = (top) => {
    let d = '';
    for (let t = from; t < to; t += STEP) d += `${d ? 'L' : 'M'}${x(t).toFixed(1)} ${y(top[t - from]).toFixed(1)}`;
    return `${d}L${x(to)} ${y(top[to - from])}V${base}H${x(from)}Z`;
  };
  const hours = [];
  const every = 60 * Math.max(1, Math.ceil((HOUR * span) / (60 * (w - 2 * SIDE))));
  for (let t = Math.ceil(from / 60) * 60; t <= to; t += every) if (Math.abs(x(t) - x(now)) >= CLEAR) hours.push(t);

  // The present minute, when the chart has it.
  const here = present !== null && present >= from && present <= to ? present : null;
  const beyond = present === null || here !== null ? 0 : present < from ? -1 : 1;
  const give = (t) => onChange(t === present ? null : t);
  const timeAt = (e) => {
    const box = ref.current.getBoundingClientRect();
    const scale = (box.width - 2 * SIDE) / span;
    let px = e.clientX - box.left - SIDE;
    let side = 0;
    // Out of the chart on the side of the present.
    if (beyond && (beyond < 0 ? e.clientX < box.left : e.clientX > box.right)) return null;
    if (here !== null) {
      const off = px - (here - from) * scale;
      if (Math.abs(off) <= CATCH) return null;
      side = Math.sign(off);
      if (Math.abs(off) < REACH) px += side * (((Math.abs(off) - CATCH) * REACH) / (REACH - CATCH)) - off;
    }
    let t = from + px / scale;
    if (t < to) t = Math.round(t / STEP) * STEP;
    // Outside the catch, a step on the side of the finger.
    if (side > 0) t = Math.max(t, (Math.floor(here / STEP) + 1) * STEP);
    if (side < 0) t = Math.min(t, (Math.ceil(here / STEP) - 1) * STEP);
    t = Math.min(to, Math.max(from, t));
    return t === present ? null : t;
  };
  const down = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    ref.current.setPointerCapture(e.pointerId);
    onHold?.(true);
    ref.current.focus({ preventScroll: true, focusVisible: false });
    change.current(timeAt(e));
  };
  // At most one change for each frame, so a moving finger stays smooth.
  const move = (e) => {
    if (!ref.current.hasPointerCapture(e.pointerId)) return;
    wanted.current = timeAt(e);
    frame.current ||= requestAnimationFrame(() => {
      frame.current = 0;
      change.current(wanted.current);
    });
  };
  const key = (e) => {
    const to_ = { Home: from, End: to }[e.key];
    const by = KEYS[e.key];
    if (to_ === undefined && by === undefined) return;
    e.preventDefault();
    if (to_ !== undefined) return give(to_);
    if (beyond && now === (beyond < 0 ? from : to)) {
      // Followed, the chart shows its end for it: the next stop is that end.
      const outward = by * beyond > 0;
      if (following) return outward ? undefined : give(now);
      if (outward) return give(present);
    }
    // On the steps of 5 minutes, and the present one is a stop between them.
    let next = (by > 0 ? Math.floor((now + by) / STEP) : Math.ceil((now + by) / STEP)) * STEP;
    if (here !== null && (here - now) * by > 0 && (next - here) * by > 0) next = here;
    give(Math.min(to, Math.max(from, next)));
  };

  return (
    <div class="time-chart">
      <ul class="time-legend" aria-label="Persone sedute per sala">
        {series.map(({ room, people }) => (
          <li key={room} class={CLASSES[room]}>
            {ROOMS[room].name} <b>{people[now - from] || 0}</b>
          </li>
        ))}
      </ul>
      <div
        class="time-slider"
        role="slider"
        tabindex="0"
        aria-label="Ora della serata"
        aria-valuemin={from}
        aria-valuemax={to}
        aria-valuenow={now}
        aria-valuetext={hhmm(now)}
        ref={ref}
        onPointerDown={down}
        onPointerMove={move}
        onLostPointerCapture={() => onHold?.(false)}
        onKeyDown={key}
        // A quick drag would be taken for a fling, which swallows the next tap.
        onTouchMove={(e) => e.preventDefault()}
      >
        {w > 0 && (
          <svg width={w} height={h} aria-hidden="true">
            <path class="time-base" d={`M${SIDE} ${base}H${w - SIDE}`} />
            {stacked.toReversed().map(({ room, top }) => (
              <path key={room} class={'time-area ' + CLASSES[room]} d={area(top)} />
            ))}
            {hours.map((t) => (
              <text key={t} x={x(t)} y={h - 3}>
                {hhmm(t)}
              </text>
            ))}
            <path class="time-line" d={`M${x(now)} 0V${base}`} />
            <circle class="time-handle" cx={x(now)} cy={base} r="9" />
          </svg>
        )}
      </div>
    </div>
  );
}
