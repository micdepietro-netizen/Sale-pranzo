// The plan section: the drawing, and what floats on it.
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { ROOMS } from '../../../plan/rooms.js';
import { modulesOf } from '../../../tables/shape.js';
import { useGlass } from '../../controls/glass.js';
import { ctx, resById, rev } from '../../context.js';
import { othersOnEvening } from '../../live/state.js';
import { center, limit, reveal, roomCamera, uncover } from '../../plan/camera.js';
import { Plan } from '../../plan/Plan.jsx';
import { bindPlan, draft, hand, press } from '../../plan/pointer.js';
import { camera, panel, room, wide } from '../../view.js';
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
const CONTROLS = '.top-row > *, .rooms:not(.away), .dock .tools, .hint span';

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

function Rooms({ seats, away, onPick }) {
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
            onPick();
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
  const base = size && areaOf(size, tablet);
  // On a tablet every room is on screen at once. The sheet does not change the
  // scale of the view.
  const home = () => roomCamera(tablet ? 'all' : room.peek(), base);
  const bb = touched && A.g[ctx.sel].bb;
  // While a sheet is up on a phone: the view from before it, which comes back
  // when it closes, the touched table, and where the app has last placed it.
  const visit = useRef(null);
  if (tablet) visit.current = null;
  else if (touched) {
    visit.current ??= { home: camera.peek(), opened: hand.n };
    const v = visit.current;
    // Another device may send a new copy of a table, with the same id.
    const same = v.table === touched || (touched.id ? v.table?.id === touched.id : v.sel === ctx.sel);
    // again: another table touched while the sheet is up.
    if (!same) Object.assign(v, { since: hand.n, placed: null, again: v.table !== undefined });
    Object.assign(v, { table: touched, sel: ctx.sel });
  }
  // The scale the app starts from for a table: the one from before the sheet,
  // whatever the table touched before was drawn at.
  const homeScale = () => (visit.current.home ?? home()).k;
  // The person has zoomed or panned since this table was touched.
  const byHand = () => hand.n !== visit.current.since;
  // The room buttons do not come back over a table drawn smaller to fit them.
  const sheetArea = () => above(base, covered, bb[3] * (byHand() ? (camera.value ?? home()).k : homeScale()), size);
  const area = base && touched && !tablet && covered ? sheetArea() : base;
  // A moved view is limited again, as the free area may have shrunk since.
  const seenAs = (moved) => (moved ? limit(moved, area) : home());
  // What the listeners see is always the last render.
  const current = useRef(null);
  current.current = () => ({ area, camera: seenAs(camera.peek()) });
  useLayoutEffect(() => {
    if (area) return bindPlan(svg.current, () => current.current());
  }, [!area]);
  // A view set by the app glides there; one moved by hand follows the finger.
  const glide = useRef(null);
  const show = (to) => {
    glide.current = to;
    camera.value = to;
  };
  // The sheet is closed: the view from before it comes back, unless the person
  // has moved the plan meanwhile.
  useLayoutEffect(() => {
    const v = visit.current;
    if (!v || touched) return;
    visit.current = null;
    if (hand.n === v.opened) show(v.home);
  }, [!touched]);
  // A turned screen starts again from the room. The keyboard only takes height,
  // and leaves the view where it was moved.
  const shape = area && `${area.w} ${tablet}`;
  const seen = useRef(shape);
  useLayoutEffect(() => {
    if (seen.current && seen.current !== shape) {
      camera.value = null;
      if (visit.current) visit.current.home = null;
    }
    seen.current = shape;
  }, [shape]);
  // The touched table is brought out from under the panel: when the panel opens,
  // and when the table, the panel or the screen changes, but never under a finger.
  const form = touched && JSON.stringify([touched.sh, touched.k, touched.a, touched.rot, touched.in, touched.h]);
  const inSight =
    touched && base && (tablet || covered) ? [ctx.sel, bb, form, covered, base.w, base.h, tablet].join() : '';
  const due = press.value ? null : inSight;

  /** Brings the touched table clear of the controls of a phone. */
  function place(now) {
    const v = visit.current;
    // The sheet of a new table may not be measured yet. The height it really
    // has decides the free space and whether the room buttons stay: wait for
    // it, so that the plan moves once.
    const real = ref.current.clientHeight - ref.current.querySelector('.sheet.panel').offsetTop;
    if (real !== covered) return setCovered(real);
    const next = { form, w: bb[2], h: bb[3], at: String(bb), sheet: String([covered, base.w, base.h]) };
    const last = v.placed;
    v.placed = next;
    const grown = last && last.form !== form && (next.w > last.w || next.h > last.h);
    const resized = !last || grown || last.sheet !== next.sheet;
    // Nothing that concerns the view: a finger lifted after a pinch.
    if (!resized && last.at === next.at) return;
    // The scale is the person's once taken; only a table just touched is still
    // brought out, at that scale.
    if (byHand() && last) return;
    const { w, h, safeTop } = size;
    const region = [0, safeTop, w, h - now.area.bottom];
    const controls = controlsOn(ref.current, svg.current);
    // The modules and the chairs, so that the whole table stays in sight.
    const rects = [...modulesOf(S.tables[ctx.sel]), ...A.g[ctx.sel].ch];
    const { k } = now.camera;
    // A dragged table and one that shrinks keep the scale: the view only slides.
    const rescale = resized && !byHand();
    const to = uncover(
      now.camera,
      rects,
      region,
      controls,
      now.area,
      rescale ? homeScale() : k,
      rescale ? undefined : k,
    );
    // Where nothing clears every control, at least out from under the panel.
    let placed = to ?? reveal(now.camera, bb, now.area);
    // Another table comes to the middle of the space left free above the sheet,
    // unless the finger that touched it has moved the plan.
    if (v.again && !last && !byHand()) {
      const top = Math.max(safeTop, ...controls.filter((c) => c[1] < region[3] / 2).map((c) => c[3]));
      const middle = [w / 2, (top + region[3]) / 2];
      placed = center(placed, modulesOf(S.tables[ctx.sel]), middle, rects, region, controls, now.area) ?? placed;
    }
    if (placed !== now.camera) show(placed);
  }

  useLayoutEffect(() => {
    if (!due) return;
    const now = current.current();
    if (!tablet) return place(now);
    const to = reveal(now.camera, bb, now.area);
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
          ease={!camera.value || camera.value === glide.current}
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
      <Tools />
      {tablet ? (
        <Legend seats={seats} tables={S.tables.length} />
      ) : (
        <Rooms
          seats={seats}
          away={!!area?.crowded}
          onPick={() => {
            // The chosen room is now the view to start from, and to stay on.
            hand.n++;
            if (visit.current) visit.current.home = null;
          }}
        />
      )}
      {touched && <TablePanel lowered={!tablet && press.value === 'drag'} onCover={setCovered} svgRef={svg} />}
    </div>
  );
}
