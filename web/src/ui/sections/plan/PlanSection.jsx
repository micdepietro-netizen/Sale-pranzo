// The plan section: the drawing, and what floats on it.
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { ROOMS } from '../../../plan/rooms.js';
import { modulesOf } from '../../../tables/shape.js';
import { ArrangeButton } from '../../controls/ArrangeButton.jsx';
import { useGlass } from '../../controls/glass.js';
import { ctx, resById, rev } from '../../context.js';
import { othersOnEvening } from '../../live/state.js';
import { limit, reveal, roomCamera, uncover } from '../../plan/camera.js';
import { Plan } from '../../plan/Plan.jsx';
import { bindPlan, draft, press } from '../../plan/pointer.js';
import { camera, panel, room, section, wide } from '../../view.js';
import { ArrangePanel } from './ArrangePanel.jsx';
import { EveningCapsule } from './EveningCapsule.jsx';
import { TablePanel } from './TablePanel.jsx';
import { Tools, Undo } from './Tools.jsx';

/**
 * Screen space taken by the floating controls, in each view. On a phone the
 * first and last control start at the safe area, never closer than MARGIN.
 */
const MARGIN = 12;
const PHONE = { top: 124, right: 0, bottom: 140, left: 0 };
const TABLET = { top: 86, right: 340, bottom: 16, left: 16 };
/** What a touched table must not lie under on a phone, besides the sheet. */
const CONTROLS = '.top-row > *, .rooms:not(.away), .dock .tools, .dock .split, .hint span';

const CLASSES = ['saletta', 'rettangolare', 'quadrata'];

/** Size and safe areas of the element, kept while it is hidden. */
export function useSize() {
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
  const clear = (controls, safe) => controls + Math.max(MARGIN, safe);
  return { w, h, ...PHONE, top: clear(PHONE.top, safeTop), bottom: clear(PHONE.bottom, safeBottom) };
}

/** The space reveal leaves above and below the table. */
const GAPS = 16;

/**
 * The free area over a sheet that takes covered pixels at the bottom. The
 * controls at the top are not a band across it: uncover() goes around them.
 * crowded: a table height pixels tall does not fit under the room buttons,
 * which go.
 */
function above(area, covered, height, { safeTop }) {
  const bottom = Math.max(area.bottom, covered);
  const crowded = area.h - area.top - bottom < height + GAPS;
  return { ...area, top: Math.max(MARGIN, safeTop), bottom, crowded };
}

/** The rectangles of the controls, in the pixels of the drawing. */
function controlsOn(section, svg) {
  const origin = svg.getBoundingClientRect();
  return [...section.querySelectorAll(CONTROLS)].map((e) => {
    const { left, top, right, bottom } = e.getBoundingClientRect();
    return [left - origin.left, top - origin.top, right - origin.left, bottom - origin.top];
  });
}

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function Rooms({ seats, away }) {
  const glass = useGlass();
  const choices = [{ id: 'all', name: 'Tutte', class: 'all' }].concat(
    ROOMS.map((r, i) => ({ id: i, name: r.name, seats: seats[i], class: CLASSES[i] })),
  );
  return (
    <div class={away ? 'glass rooms away' : 'glass rooms'} role="group" aria-label="Sale" ref={glass}>
      {choices.map((c) => (
        <button
          key={c.id}
          type="button"
          class={c.class}
          aria-pressed={room.value === c.id ? 'true' : 'false'}
          onClick={() => {
            camera.value = null;
            room.value = c.id;
          }}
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
  const svg = useRef(null);
  const { S, A } = ctx;
  const seats = ROOMS.map((_, i) => A.g.reduce((sum, g) => sum + (g.r === i ? g.n : 0), 0));
  const tablet = wide.value;
  // What the panel of the touched table takes from the bottom of a phone.
  const [measured, setCovered] = useState(0);
  // Held during a drag, so that the free area does not jump under the finger.
  const cover = useRef(0);
  if (press.value !== 'drag') cover.current = measured;
  const covered = cover.current;
  const touched = panel.value?.kind === 'table' && S.tables[ctx.sel];
  // On a tablet the options are there whenever no table is touched.
  const kind = panel.value?.kind;
  const options = section.value === 'plan' && (kind === 'arrange' || (tablet && !kind));
  const base = size && areaOf(size, tablet);
  // On a tablet every room is on screen at once. The sheet does not change the
  // scale of the view.
  const home = () => roomCamera(tablet ? 'all' : room.peek(), base);
  const bb = touched && A.g[ctx.sel].bb;
  // The scale the touched table had before it was drawn smaller to fit: the
  // room buttons do not come back over it because of that.
  const shrunk = useRef(null);
  const sheetArea = () => {
    const { k } = camera.value ?? home();
    const was = shrunk.current;
    return above(base, covered, bb[3] * (was?.sel === ctx.sel && was.to === k ? was.from : k), size);
  };
  const area = base && touched && !tablet && covered ? sheetArea() : base;
  // A moved view is limited again, as the free area may have shrunk since.
  const seenAs = (moved) => (moved ? limit(moved, area) : home());
  // What the listeners see is always the last render.
  const current = useRef(null);
  current.current = () => ({ area, camera: seenAs(camera.peek()) });
  useLayoutEffect(() => {
    if (area) return bindPlan(svg.current, () => current.current());
  }, [!area]);
  // A turned screen starts again from the room. The keyboard only takes height,
  // and leaves the view where it was moved.
  const shape = area && `${area.w} ${tablet}`;
  const seen = useRef(shape);
  useLayoutEffect(() => {
    if (seen.current && seen.current !== shape) camera.value = null;
    seen.current = shape;
  }, [shape]);
  // The touched table is brought out from under the panel: when the panel opens,
  // and when the table, the panel or the screen changes, but never under a finger.
  const inSight = touched && base && (tablet || covered) ? [ctx.sel, bb, covered, base.w, base.h, tablet].join() : '';
  const due = press.value ? null : inSight;
  useLayoutEffect(() => {
    if (!due) return;
    const now = current.current();
    let to = null;
    if (!tablet) {
      const { w, h, safeTop } = size;
      const region = [0, safeTop, w, h - now.area.bottom];
      const controls = controlsOn(ref.current, svg.current);
      // The modules and the chairs, so that the whole table stays in sight.
      const rects = [...modulesOf(S.tables[ctx.sel]), ...A.g[ctx.sel].ch];
      to = uncover(now.camera, rects, region, controls, now.area);
      if (to && to.k < now.camera.k) {
        const was = shrunk.current;
        const from = was?.sel === ctx.sel && was.to === now.camera.k ? was.from : now.camera.k;
        shrunk.current = { sel: ctx.sel, from, to: to.k };
      }
    }
    // Where nothing clears every control, at least out from under the panel.
    to ??= reveal(now.camera, bb, now.area);
    if (to !== now.camera) camera.value = to;
  }, [due]);
  // Read here, so that choosing a room redraws.
  void room.value;
  const view = area && seenAs(camera.value);
  const others = othersOnEvening().map(({ name, sel }) => ({ name, sel }));
  return (
    <div class="plan-section" ref={ref}>
      {area && (
        <Plan
          tables={S.tables}
          geometry={A.g}
          camera={view}
          ease={!camera.value}
          far={!tablet && view.k < 0.25}
          selected={ctx.sel}
          resById={resById}
          zones={S.zones}
          draft={draft.value}
          others={others}
          doorsOpen={S.p.doors}
          svgRef={svg}
        />
      )}
      <div class="top-row">
        <EveningCapsule />
        <Undo />
      </div>
      <Tools>
        <ArrangeButton docked={tablet && options} />
      </Tools>
      {tablet ? <Legend seats={seats} tables={S.tables.length} /> : <Rooms seats={seats} away={!!area?.crowded} />}
      {options && <ArrangePanel docked={tablet} />}
      {touched && <TablePanel lowered={!tablet && press.value === 'drag'} onCover={setCovered} svgRef={svg} />}
    </div>
  );
}
