// The plan section: the drawing, and what floats on it.
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { bbox } from '../../../core/geometry.js';
import { ROOMS } from '../../../plan/rooms.js';
import { ArrangeButton } from '../../controls/ArrangeButton.jsx';
import { useGlass } from '../../controls/glass.js';
import { ctx, resById, rev } from '../../context.js';
import { othersOnEvening } from '../../live/state.js';
import { bringIn, limit, reveal, roomCamera } from '../../plan/camera.js';
import { allDistances, pickDistances, problems, withGrid } from '../../plan/labels.js';
import { passageImage, theme } from '../../plan/passages.js';
import { Plan } from '../../plan/Plan.jsx';
import { bindPlan, draft, press } from '../../plan/pointer.js';
import { busy, camera, mode, panel, road, room, section, wide } from '../../view.js';
import { ArrangePanel } from './ArrangePanel.jsx';
import { ChecksPanel } from './ChecksPanel.jsx';
import { EveningCapsule } from './EveningCapsule.jsx';
import { NoTables } from './NoTables.jsx';
import { TablePanel } from './TablePanel.jsx';
import { Tools, Undo } from './Tools.jsx';

/**
 * Screen space taken by the floating controls, in each view. On a phone the
 * first and last control start at the safe area, never closer than MARGIN.
 */
const MARGIN = 12;
const PHONE = { top: 124, right: 0, bottom: 140, left: 0 };
const TABLET = { top: 86, right: 340, bottom: 16, left: 16 };
/** What is left at the top of a phone without the room buttons. */
const CAPSULE = 60;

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
  const clear = (controls, safe) => controls + Math.max(MARGIN, safe);
  return { w, h, ...PHONE, top: clear(PHONE.top, safeTop), bottom: clear(PHONE.bottom, safeBottom) };
}

/** The space reveal leaves above and below the table. */
const GAPS = 16;

/**
 * Under this height the controls at the top cannot be kept out of the free
 * area: the camera would take a sliver for the whole screen, and stop a table
 * near the edge of the building under the sheet.
 */
const MIN_PLAN = 128;

/**
 * The free area over a sheet that takes covered pixels at the bottom. crowded:
 * a table height pixels tall does not fit under the room buttons, which go.
 * tight: not even under the capsule, which then shrinks to the name.
 */
function above(area, covered, height, { safeTop }) {
  const bottom = Math.max(area.bottom, covered);
  const crowded = area.h - area.top - bottom < height + GAPS;
  let top = crowded ? CAPSULE + Math.max(MARGIN, safeTop) : area.top;
  const tight = area.h - top - bottom < MIN_PLAN;
  if (tight) top = Math.max(MARGIN, safeTop);
  return { ...area, top, bottom, crowded, tight };
}

/** The legend and its margins, at the bottom left of a tablet. */
const LEGEND = 318;

/**
 * The analysis to check: during a drag it has no grid, and what only the grid
 * finds is taken from the last full one.
 */
function useChecked(A) {
  const full = useRef(null);
  if (A.main) full.current = A;
  return A.main || !full.current ? A : withGrid(A, full.current);
}

/**
 * The image of the passages, made only when the road shows it, once for each
 * full analysis and theme, and never during a drag.
 */
function usePassages(A, on, dragging) {
  const made = useRef({});
  const colors = theme.value;
  const last = made.current;
  if (on && !dragging && A.main && (last.A !== A || last.colors !== colors)) {
    made.current = { A, colors, url: passageImage(A) };
  }
  return made.current.url;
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

/** note: a line about the connection, for the capsule. */
export function PlanSection({ note }) {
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
  const checked = useChecked(A);
  const list = problems({ S, A: checked, unplaced: ctx.unplaced, autoSplit: ctx.autoSplit });
  const wrong = list.filter((p) => !p.ok);
  // What is wrong with each table.
  const marked = S.tables.map((_, i) => {
    const about = wrong.filter((p) => p.tables.includes(i)).map((p) => p.short.replace(/^.*?: /, ''));
    return [...new Set(about)].join(', ');
  });
  const passages = usePassages(A, road.value, press.value === 'drag');
  // The list belongs to Pianta.
  const checking = panel.value?.kind === 'checks';
  useLayoutEffect(() => {
    if (checking && section.value !== 'plan') panel.value = null;
  }, [checking, section.value]);
  // On a tablet the options are there whenever no table is touched.
  const kind = panel.value?.kind;
  const options = section.value === 'plan' && (kind === 'arrange' || (tablet && !kind));
  const base = size && areaOf(size, tablet);
  // On a tablet every room is on screen at once. The sheet does not change the
  // scale of the view.
  const home = () => roomCamera(tablet ? 'all' : room.peek(), base);
  const bb = touched && A.g[ctx.sel].bb;
  const area =
    base && touched && !tablet && covered ? above(base, covered, bb[3] * (camera.value ?? home()).k, size) : base;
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
    const to = reveal(now.camera, bb, now.area);
    if (to !== now.camera) camera.value = to;
  }, [due]);
  // Read here, so that choosing a room redraws.
  void room.value;
  const view = area && seenAs(camera.value);
  const others = othersOnEvening().map(({ name, sel }) => ({ name, sel }));
  const distances = view
    ? pickDistances(allDistances(A.g, S.p), { road: road.value, selected: ctx.sel, k: view.k })
    : [];
  const showTables = (indexes) => {
    const clear = tablet ? { ...base, left: LEGEND } : base;
    const from = current.current().camera;
    const to = bringIn(from, bbox(indexes.map((i) => A.g[i].bb)), clear);
    if (to !== from) camera.value = to;
  };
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
          problems={marked}
          distances={distances}
          road={road.value}
          passages={passages}
          fading={press.value === 'drag'}
          doorsOpen={S.p.doors}
          svgRef={svg}
        />
      )}
      <div class="top-row">
        <EveningCapsule wrong={wrong} note={note} compact={!!area?.tight} onShow={showTables} />
        <Undo />
      </div>
      <Tools>
        <ArrangeButton docked={tablet && options} />
      </Tools>
      {tablet ? <Legend seats={seats} tables={S.tables.length} /> : <Rooms seats={seats} away={!!area?.crowded} />}
      {area && !S.tables.length && !mode.value && !busy.value && <NoTables area={area} tablet={tablet} />}
      {options && <ArrangePanel docked={tablet} />}
      {section.value === 'plan' && checking && <ChecksPanel list={list} onShow={showTables} />}
      {touched && <TablePanel lowered={!tablet && press.value === 'drag'} onCover={setCovered} svgRef={svg} />}
    </div>
  );
}
