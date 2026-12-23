// The plan section: the capsule of the evening, the rooms and the drawing.
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { ROOMS } from '../../../plan/rooms.js';
import { useGlass } from '../../controls/glass.js';
import { ctx, resById, rev } from '../../context.js';
import { othersOnEvening } from '../../live/state.js';
import { roomCamera } from '../../plan/camera.js';
import { Plan } from '../../plan/Plan.jsx';
import { room, wide } from '../../view.js';
import { EveningCapsule } from './EveningCapsule.jsx';

/**
 * Screen space taken by the floating controls, in each view. On a phone the
 * safe areas of the screen come on top of it.
 */
const PHONE = { top: 136, right: 0, bottom: 152, left: 0 };
const TABLET = { top: 86, right: 340, bottom: 16, left: 16 };

const CLASSES = ['saletta', 'rettangolare', 'quadrata'];

/** Size and safe areas of the element, kept while it is hidden. */
function useSize() {
  const ref = useRef(null);
  const [size, setSize] = useState(null);
  useLayoutEffect(() => {
    const element = ref.current;
    const measure = () => {
      const { clientWidth: w, clientHeight: h } = element;
      // The stylesheet puts the safe areas in the padding.
      const style = getComputedStyle(element);
      const next = { w, h, safeTop: parseFloat(style.paddingTop), safeBottom: parseFloat(style.paddingBottom) };
      if (w && h) setSize((old) => (old && JSON.stringify(old) === JSON.stringify(next) ? old : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, size];
}

/** The screen and the space the controls take on it. */
function areaOf({ w, h, safeTop, safeBottom }, tablet) {
  if (tablet) return { w, h, ...TABLET };
  return { w, h, ...PHONE, top: PHONE.top + safeTop, bottom: PHONE.bottom + safeBottom };
}

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function Rooms({ seats }) {
  const glass = useGlass();
  const choices = [{ id: 'all', name: 'Tutte', class: 'all' }].concat(
    ROOMS.map((r, i) => ({ id: i, name: r.name, seats: seats[i], class: CLASSES[i] })),
  );
  return (
    <div class="glass rooms" role="group" aria-label="Sale" ref={glass}>
      {choices.map((c) => (
        <button
          key={c.id}
          type="button"
          class={c.class}
          aria-pressed={room.value === c.id ? 'true' : 'false'}
          onClick={() => (room.value = c.id)}
        >
          {c.name}
          {c.seats !== undefined && (
            <>
              {' '}
              <b>{c.seats}</b>
            </>
          )}
        </button>
      ))}
    </div>
  );
}

function Legend({ seats, tables }) {
  const total = seats.reduce((a, b) => a + b, 0);
  return (
    <div class="legend">
      <p>
        <b>{count(total, 'coperto', 'coperti')}</b>
        <span>{count(tables, 'tavolo', 'tavoli')}</span>
      </p>
      <ul aria-label="Posti per sala">
        {ROOMS.map((r, i) => (
          <li key={r.k} class={CLASSES[i]}>
            <span>{r.name}</span>
            <b>{seats[i]}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PlanSection() {
  // Redraw when ctx changes.
  void rev.value;
  const [ref, size] = useSize();
  const { S, A } = ctx;
  const seats = ROOMS.map((_, i) => A.g.reduce((sum, g) => sum + (g.r === i ? g.n : 0), 0));
  const tablet = wide.value;
  const area = size && areaOf(size, tablet);
  const others = othersOnEvening().map(({ name, sel }) => ({ name, sel }));
  return (
    <div class="plan-section" ref={ref}>
      {area && (
        <Plan
          tables={S.tables}
          geometry={A.g}
          // On a tablet every room is on screen at once.
          camera={roomCamera(tablet ? 'all' : room.value, area)}
          resById={resById}
          zones={S.zones}
          others={others}
          doorsOpen={S.p.doors}
        />
      )}
      <EveningCapsule />
      {tablet ? <Legend seats={seats} tables={S.tables.length} /> : <Rooms seats={seats} />}
    </div>
  );
}
