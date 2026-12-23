// The plan section: the drawing, and what floats on it.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { bbox } from '../../../core/geometry.js';
import { ROOMS } from '../../../plan/rooms.js';
import { modulesOf } from '../../../tables/shape.js';
import { ArrangeButton } from '../../controls/ArrangeButton.jsx';
import { useGlass } from '../../controls/glass.js';
import { ctx, resById, rev } from '../../context.js';
import { othersOnEvening } from '../../live/state.js';
import { bringIn, center, limit, reveal, roomCamera, uncover } from '../../plan/camera.js';
import { allDistances, passagesOf, pickDistances, pillSize, problems, withGrid, zoomStep } from '../../plan/labels.js';
import { passageImage, theme } from '../../plan/passages.js';
import { Plan } from '../../plan/Plan.jsx';
import { bindPlan, draft, hand, press } from '../../plan/pointer.js';
import { busy, camera, mode, panel, road, room, section, upright, wide } from '../../view.js';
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

/** What is left at the top of a phone without the room buttons. */
const CAPSULE = 60;

/**
 * Under this height between the capsule and a sheet, the capsule gives up its
 * second line.
 */
const MIN_PLAN = 128;

/**
 * The free area over a sheet that takes covered pixels at the bottom. The
 * controls at the top are not a band across it: uncover() goes around them.
 * crowded: a table height pixels tall does not fit under the room buttons,
 * which go. tight: nor does a plan worth seeing under the capsule, which then
 * shrinks to the name.
 */
function above(area, covered, height, { safeTop }) {
  const bottom = Math.max(area.bottom, covered);
  const crowded = area.h - area.top - bottom < height + GAPS;
  const under = crowded ? CAPSULE + Math.max(MARGIN, safeTop) : area.top;
  const tight = area.h - under - bottom < MIN_PLAN;
  return { ...area, top: Math.max(MARGIN, safeTop), bottom, crowded, tight };
}

/** The rectangles of the controls, in the pixels of the drawing. */
function controlsOn(section, svg) {
  const origin = svg.getBoundingClientRect();
  return [...section.querySelectorAll(CONTROLS)].map((e) => {
    const { left, top, right, bottom } = e.getBoundingClientRect();
    return [left - origin.left, top - origin.top, right - origin.left, bottom - origin.top];
  });
}

/** The legend and its margins, at the bottom left of a tablet. */
const LEGEND = 318;

/**
 * checked is the analysis to check: a light one has no grid, and what only the
 * grid finds is taken from the last full one. passable is the one the passages
 * are drawn from.
 */
function useChecked(A) {
  const full = useRef(null);
  if (A.main) full.current = A;
  return useMemo(
    () => ({
      checked: A.main || !full.current ? A : withGrid(A, full.current),
      passable: passagesOf(A, full.current),
    }),
    [A],
  );
}

/**
 * The image of the passages of a full analysis, made while the road shows it on
 * screen. stale: it is still the one of before, while the new one is built.
 */
function usePassages(A, on) {
  const [made, setMade] = useState({});
  const colors = theme.value;
  const stale = made.A !== A || made.colors !== colors;
  const due = on && !!A.main && stale;
  useEffect(() => {
    if (!due) return;
    let dropped = false;
    passageImage(A, () => dropped).then((url) => url && setMade({ A, colors, url }));
    return () => (dropped = true);
  }, [due, A, colors]);
  return { url: made.url, stale };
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
  const { checked, passable } = useChecked(A);
  // Not at each pan: everything they are made from comes with a new analysis.
  const { list, wrong, marked } = useMemo(() => {
    const list = problems({ S, A: checked, unplaced: ctx.unplaced, autoSplit: ctx.autoSplit });
    const wrong = list.filter((p) => !p.ok);
    // What is wrong with each table.
    const marked = S.tables.map((_, i) => {
      const about = wrong.filter((p) => p.tables.includes(i)).map((p) => p.short.replace(/^.*?: /, ''));
      return [...new Set(about)].join(', ');
    });
    return { list, wrong, marked };
  }, [checked, ctx.unplaced, ctx.autoSplit]);
  const near = useMemo(() => allDistances(A.g, S.p), [A]);
  const onScreen = section.value === 'plan' && !upright.value;
  const passages = usePassages(passable, road.value && onScreen && press.value !== 'drag');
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

  /** The rectangles of the labels of the touched table's distances at scale k. */
  const labelsAt = (k) =>
    pickDistances(near, { road: road.peek(), selected: ctx.sel, k: zoomStep(k) })
      .filter((d) => d.tables.includes(ctx.sel))
      .map((d) => {
        const { w, h } = pillSize(d.bad, k);
        return [(d.x1 + d.x2 - w / k) / 2, (d.y1 + d.y2 - h / k) / 2, w / k, h / k];
      });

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
    const fit = (what) =>
      uncover(now.camera, what, region, controls, now.area, rescale ? homeScale() : k, rescale ? undefined : k);
    // With the labels of its distances; the table alone where those do not fit.
    let keep = (at) => [...rects, ...labelsAt(at)];
    let to = fit(keep);
    if (!to) {
      keep = rects;
      to = fit(keep);
    }
    // Where nothing clears every control, at least out from under the panel.
    let placed = to ?? reveal(now.camera, bb, now.area);
    // Another table comes to the middle of the space left free above the sheet,
    // unless the finger that touched it has moved the plan.
    if (v.again && !last && !byHand()) {
      const top = Math.max(safeTop, ...controls.filter((c) => c[1] < region[3] / 2).map((c) => c[3]));
      const middle = [w / 2, (top + region[3]) / 2];
      placed = center(placed, modulesOf(S.tables[ctx.sel]), middle, keep, region, controls, now.area) ?? placed;
    }
    if (placed !== now.camera) show(placed);
  }

  useLayoutEffect(() => {
    if (!due) return;
    const now = current.current();
    if (!tablet) return place(now);
    const to = reveal(now.camera, bbox([bb, ...labelsAt(now.camera.k)]), now.area);
    if (to !== now.camera) camera.value = to;
  }, [due]);
  // Read here, so that choosing a room redraws.
  void room.value;
  const view = area && seenAs(camera.value);
  const others = othersOnEvening().map(({ name, sel }) => ({ name, sel }));
  const step = view && zoomStep(view.k);
  const distances = useMemo(
    () => (step ? pickDistances(near, { road: road.value, selected: ctx.sel, k: step }) : []),
    [near, road.value, ctx.sel, step],
  );
  const showTables = (indexes) => {
    const clear = tablet ? { ...base, left: LEGEND } : base;
    const bb = bbox(indexes.map((i) => A.g[i].bb));
    // A table's sheet that is closing brings back the view from before it, over
    // this one: that view is then the one to move.
    const v = visit.current;
    const returning = v && hand.n === v.opened;
    const from = returning ? (v.home ?? home()) : current.current().camera;
    const to = bringIn(from, bb, clear);
    if (to === from) return;
    if (returning) v.home = to;
    else camera.value = to;
  };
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
          problems={marked}
          distances={distances}
          road={road.value}
          passages={passages.url}
          stale={passages.stale}
          fading={press.value === 'drag'}
          doorsOpen={S.p.doors}
          svgRef={svg}
        />
      )}
      <div class="top-row">
        <EveningCapsule
          wrong={wrong}
          notes={list.length - wrong.length}
          note={note}
          compact={!!area?.tight}
          onShow={showTables}
        />
        <Undo />
      </div>
      <Tools>
        <ArrangeButton docked={tablet && options} />
      </Tools>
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
      {area && !S.tables.length && !mode.value && !busy.value && <NoTables area={area} tablet={tablet} />}
      {options && <ArrangePanel docked={tablet} />}
      {section.value === 'plan' && checking && <ChecksPanel list={list} onShow={showTables} />}
      {touched && <TablePanel lowered={!tablet && press.value === 'drag'} onCover={setCovered} svgRef={svg} />}
    </div>
  );
}
