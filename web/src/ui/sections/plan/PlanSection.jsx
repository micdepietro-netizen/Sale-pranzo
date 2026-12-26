// The plan section: the drawing, and what floats on it.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { bbox } from '../../../core/geometry.js';
import { ROOMS } from '../../../plan/rooms.js';
import { modulesOf, shape as shapeOf, seatsKey } from '../../../tables/shape.js';
import { proposals } from '../../actions/proposals.js';
import { select } from '../../actions/tables.js';
import { ArrangeButton } from '../../controls/ArrangeButton.jsx';
import { useGlass } from '../../controls/glass.js';
import { ctx, resById, rev } from '../../context.js';
import { othersOnEvening } from '../../live/state.js';
import { bringIn, center, limit, reveal, roomCamera, uncover } from '../../plan/camera.js';
import { atHome, chosen, shownAt, START, viewOf } from '../../plan/home.js';
import { passagesOf, pickDistances, pillSize, withGrid, zoomStep } from '../../plan/labels.js';
import { passageImage, theme } from '../../plan/passages.js';
import { Plan } from '../../plan/Plan.jsx';
import { bindPlan, draft, press } from '../../plan/pointer.js';
import { tabletSpace } from '../../plan/tablet.js';
import { useProblems } from '../../plan/useProblems.js';
import { goToTime } from './goToTime.js';
import { camera, compact, mode, narrow, panel, road, room, section, timeOpen, upright, wide } from '../../view.js';
import { ArrangePanel } from './ArrangePanel.jsx';
import { ChecksPanel } from './ChecksPanel.jsx';
import { EveningCapsule } from './EveningCapsule.jsx';
import { PlanTime } from './PlanTime.jsx';
import { Proposals } from './Proposals.jsx';
import { TablePanel } from './TablePanel.jsx';
import { useFloor, useFloorPassages } from './useFloor.js';
import { Tools, Undo } from './Tools.jsx';

/**
 * Screen space taken by the floating controls, in each view. On a phone the
 * first and last control start at the safe area, never closer than MARGIN.
 */
const MARGIN = 12;
const PHONE = { top: 124, right: 0, bottom: 140, left: 0 };
/** The bottom when the chart of the time stands where the tools are. */
const PHONE_CHART = 208;
/** And when the card of the proposals does. */
const PHONE_CARD = 318;
/**
 * A phone this short has a room taller than what the controls leave: it comes
 * lower, so that its wall keeps clear of the room buttons.
 */
const SHORT = 780;
const LOWER = 8;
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
function areaOf({ w, h, safeTop, safeBottom }, under, drop) {
  const clear = (controls, safe) => controls + Math.max(MARGIN, safe);
  const bottom = under ?? PHONE.bottom - (h < SHORT ? LOWER : 0);
  return { w, h, ...PHONE, top: clear(PHONE.top + drop, safeTop), bottom: clear(bottom, safeBottom) };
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
  // The notice that stays is not a part of the section.
  const notices = section.ownerDocument.querySelectorAll('.notice-stays:not([hidden])');
  return [...section.querySelectorAll(CONTROLS), ...notices].map((e) => {
    const { left, top, right, bottom } = e.getBoundingClientRect();
    return [left - origin.left, top - origin.top, right - origin.left, bottom - origin.top];
  });
}

/** The legend and its margins, at the bottom left of a tablet. */
const LEGEND = 318;
/** The bar, the strip of the legend and their margins, on a small tablet. */
const STRIP = 140;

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

/**
 * value is the room shown; onChoose gets the one touched. onDrop gets how much
 * lower than usual the buttons stand, under a capsule made taller by large text.
 */
export function Rooms({ seats, away, value, onChoose, onDrop }) {
  const glass = useGlass();
  // Under the capsule, which large text makes taller.
  useLayoutEffect(() => {
    const row = glass.current.parentElement.querySelector('.top-row');
    const observer = new ResizeObserver(() => {
      glass.current.style.top = `calc(var(--top) + ${Math.max(60, row.offsetHeight + 8)}px)`;
      // A hidden row has no height.
      if (row.offsetHeight) onDrop?.(Math.max(0, row.offsetHeight + 8 - 60));
    });
    observer.observe(row);
    return () => observer.disconnect();
  }, []);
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
          aria-pressed={value === c.id ? 'true' : 'false'}
          onClick={() => onChoose(c.id)}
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

/** seated: the people of each room at the minute shown, or null for the seats alone. */
function Legend({ seats, seated, tables, modules, strip }) {
  const total = seats.reduce((a, b) => a + b, 0);
  return (
    <div class="legend" style={strip ? { width: strip + 'px' } : undefined}>
      <p>
        <b>{count(total, 'coperto', 'coperti')}</b>
        <span>
          {count(tables, 'tavolo', 'tavoli')}
          <i>, {count(modules, 'modulo', 'moduli')}</i>
        </span>
      </p>
      <ul aria-label={seated ? 'Seduti e posti per sala' : 'Posti per sala'}>
        {ROOMS.map((r, i) => (
          <li key={r.k} class={CLASSES[i]}>
            <span>{r.name}</span>
            <b>{seated ? `${seated[i]} su ${seats[i]}` : seats[i]}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

function chooseRoom(id) {
  select(-1);
  room.value = id;
  camera.value = chosen(camera.peek());
}

export function PlanSection() {
  // Redraw when ctx changes.
  void rev.value;
  const [ref, size] = useSize();
  const svg = useRef(null);
  const { S, A } = ctx;
  const floor = useFloor();
  const seats = ROOMS.map((_, i) => floor.geometry.reduce((sum, g) => sum + (g.r === i ? g.n : 0), 0));
  const tablet = wide.value;
  // What the card of a table takes from the bottom of a phone.
  const [measured, setCovered] = useState(0);
  const [drop, setDrop] = useState(0);
  // Held during a drag, so that the free area does not jump under the finger.
  const cover = useRef(0);
  if (press.value !== 'drag') cover.current = measured;
  const covered = cover.current;
  // The marked table while its card is open: a table only marked moves nothing.
  const touched = panel.value?.kind === 'table' && S.tables[ctx.sel];
  const { checked, passable } = useChecked(A);
  // Not at each pan: everything they are made from comes with a new analysis.
  const { list, wrong, marked } = useProblems(checked, floor);
  const near = floor.near;
  const onScreen = section.value === 'plan' && !upright.value;
  const roadOn = road.value && onScreen;
  const floorFull = useFloorPassages(floor.indexes, !!floor.live, roadOn);
  const passages = usePassages(floor.live ? (floorFull ?? A) : passable, roadOn && press.value !== 'drag');
  const checking = panel.value?.kind === 'checks';
  // The chart is drawn again after a change of the tables, not under a finger.
  const chartVersion = useRef(ctx.version);
  if (press.value !== 'drag') chartVersion.current = ctx.version;
  // A table touched on a phone takes the place of the chart.
  useLayoutEffect(() => {
    if (touched && !tablet) timeOpen.value = false;
  }, [touched && !tablet]);
  // On a tablet the plan is darkened under the card: a tool that works on the plan closes it.
  useLayoutEffect(() => {
    if (tablet && mode.value && panel.peek()?.kind === 'table') select(-1);
  }, [mode.value]);
  // On a tablet the options are there whenever no table is touched.
  const kind = panel.value?.kind;
  const options = section.value === 'plan' && (kind === 'arrange' || (tablet && !kind));
  const space = size && tablet ? tabletSpace(size.w, size.h, { small: compact.value, narrow: narrow.value }) : null;
  const charted = timeOpen.value;
  // The proposals stay until another panel is opened.
  const proposing = !kind && !!proposals.value;
  const under = charted ? PHONE_CHART : proposing ? PHONE_CARD : undefined;
  const base = space ? space.area : size && areaOf(size, under, drop);
  // On a tablet every room is on screen at once. The sheet does not change the
  // scale of the view.
  const roomView = () => (space ? space.view : roomCamera(room.peek(), base));
  const homeView = (state) => state.home ?? roomView();
  const bb = touched && floor.all[ctx.sel].bb;
  // While a sheet is up on a phone: the touched table, what the person had done
  // when it was touched, and where the app has last placed it.
  const visit = useRef(null);
  if (tablet) visit.current = null;
  else if (touched) {
    const v = (visit.current ??= {});
    // Another device may send a new copy of a table, with the same id.
    const same = v.table === touched || (touched.id ? v.table?.id === touched.id : v.sel === ctx.sel);
    if (!same) {
      const { zooms, pans } = camera.peek();
      // again: another table touched while the sheet is up.
      Object.assign(v, { zooms, pans, placed: null, again: v.table !== undefined });
    }
    Object.assign(v, { table: touched, sel: ctx.sel });
  }
  // Since this table was touched the person has chosen a scale, or a place too.
  const held = () => camera.peek().zooms !== visit.current.zooms;
  const moved = () => held() || camera.peek().pans !== visit.current.pans;
  // The room buttons do not come back over a table drawn smaller to fit them.
  const sheetArea = () => {
    const { k } = moved() ? viewOf(camera.peek(), roomView()) : homeView(camera.peek());
    return above(base, covered, bb[3] * k, size);
  };
  const area = base && touched && !tablet && covered ? sheetArea() : base;
  // A view is limited again, as the free area may have shrunk since.
  const seenAs = (state) => (state.at || state.home ? limit(viewOf(state), area) : roomView());
  // What the listeners see is always the last render.
  const current = useRef(null);
  current.current = () => ({
    area,
    camera: seenAs(camera.peek()),
    room: roomView(),
    // A card about to close under the finger leaves the view where it is.
    leave: () => (visit.current = null),
  });
  useLayoutEffect(() => {
    if (area) return bindPlan(svg.current, () => current.current());
  }, [!area]);
  // The sheet is closed: back to the view the person has chosen.
  useLayoutEffect(() => {
    if (!visit.current || touched) return;
    visit.current = null;
    // Closed by a tap on another table: the view stays where the finger is.
    if (S.tables[ctx.sel] && !ctx.card) return;
    camera.value = atHome(camera.peek());
  }, [!touched]);
  // A change of the size of the window starts again from home, and on a turned
  // tablet from the whole plan. On a tablet the keyboard only takes height, and
  // leaves the view where it was moved.
  const shape = size && `${tablet} ${compact.value} ${size.w} ${tablet ? '' : size.h}`;
  const seen = useRef(shape);
  useLayoutEffect(() => {
    const before = seen.current;
    seen.current = shape;
    if (!before || before === shape) return;
    const phone = !tablet && before.startsWith('false');
    camera.value = phone ? atHome(camera.peek()) : START;
    // The touched table is brought out again, as if just touched.
    const { zooms, pans } = camera.peek();
    if (visit.current) Object.assign(visit.current, { zooms, pans, placed: null, again: false });
  }, [shape]);
  // The touched table is brought out from under the panel: when the panel opens,
  // and when the table, the panel or the screen changes, but never under a
  // finger. A tablet has no use for the form of the table: only where it is.
  const form =
    touched && !tablet
      ? JSON.stringify([touched.sh, touched.k, touched.a, touched.rot, touched.in, touched.h, seatsKey(touched)])
      : '';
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
    // A scale chosen by hand on this table is left alone, and after a pan the
    // view does not follow a table that only moves. A table just touched is
    // still brought out.
    if (last && (held() || (!resized && moved()))) return;
    const { w, h, safeTop } = size;
    const region = [0, safeTop, w, h - now.area.bottom];
    const controls = controlsOn(ref.current, svg.current);
    // The modules and the chairs, so that the whole table stays in sight.
    const rects = [...modulesOf(S.tables[ctx.sel]), ...floor.all[ctx.sel].ch];
    // The first table of a sheet is shown from home, whatever a glide stopped
    // half way has left on screen; then from where the view is.
    const state = camera.peek();
    const first = !last && !v.again && !moved();
    const from = first && state.at ? limit(homeView(state), now.area) : now.camera;
    // A dragged table and one that shrinks keep the scale: the view only slides.
    const rescale = resized && !held();
    const fit = (what) =>
      uncover(
        from,
        what,
        region,
        controls,
        now.area,
        rescale ? homeView(state).k : from.k,
        rescale ? undefined : from.k,
      );
    // With the labels of its distances; the table alone where those do not fit.
    let keep = (at) => [...rects, ...labelsAt(at)];
    let to = fit(keep);
    if (!to) {
      keep = rects;
      to = fit(keep);
    }
    // A tall sheet may leave a strip the table only fits in drawn tiny, or not at
    // all: it keeps its place.
    if (now.area.tight && (!to || to.k < from.k * 0.4)) return;
    // Where nothing clears every control, at least out from under the panel.
    let placed = to ?? reveal(from, bb, now.area);
    // Another table comes to the middle of the space left free above the sheet,
    // unless the finger that touched it has moved the plan.
    if (v.again && !last && !moved()) {
      const top = Math.max(safeTop, ...controls.filter((c) => c[1] < region[3] / 2).map((c) => c[3]));
      const middle = [w / 2, (top + region[3]) / 2];
      placed = center(placed, modulesOf(S.tables[ctx.sel]), middle, keep, region, controls, now.area) ?? placed;
    }
    if (placed !== now.camera) camera.value = shownAt(camera.peek(), placed);
  }

  useLayoutEffect(() => {
    if (!due) return;
    if (tablet) {
      const now = current.current();
      const to = reveal(now.camera, bbox([bb, ...labelsAt(now.camera.k)]), now.area);
      if (to !== now.camera) camera.value = shownAt(camera.peek(), to, false);
      return;
    }
    // A sheet just opened grows when its drawing has been measured: a frame
    // later it has its height, and the plan moves once.
    const frame = requestAnimationFrame(() => place(current.current()));
    return () => cancelAnimationFrame(frame);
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
  // Where the person asks to look, so it is kept as the view they have chosen.
  const showTables = (indexes) => {
    goToTime(floor.live, indexes);
    // Clear of the legend too: beside it, or above the strip of a small tablet.
    const legend = compact.peek() ? { bottom: STRIP } : { left: LEGEND };
    const clear = tablet ? { ...base, ...legend } : base;
    const bb = bbox(indexes.map((i) => floor.all[i].bb));
    // From the view that comes back, if the sheet of a table is closing.
    const from = visit.current ? homeView(camera.peek()) : current.current().camera;
    const to = bringIn(from, bb, clear);
    if (to !== from) camera.value = chosen(camera.peek(), to);
  };
  return (
    <div class="plan-section" ref={ref}>
      {area && (
        <Plan
          tables={S.tables}
          geometry={floor.all}
          live={floor.live}
          camera={view}
          ease={camera.value.glide}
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
          under={tablet && !!touched}
        />
      )}
      <div class="top-row">
        <EveningCapsule wrong={wrong} notes={list.length - wrong.length} />
        <Undo />
      </div>
      {(tablet || (!charted && !proposing)) && (
        <Tools>
          <ArrangeButton docked={tablet && options} />
        </Tools>
      )}
      {charted && <PlanTime version={chartVersion.current} />}
      {tablet && charted ? null : tablet ? (
        <Legend
          seats={seats}
          seated={floor.seated}
          tables={floor.indexes.length}
          modules={floor.indexes.reduce((sum, i) => sum + shapeOf(S.tables[i]).n, 0)}
          strip={compact.value ? space?.strip : undefined}
        />
      ) : (
        <Rooms seats={seats} away={!!area?.crowded} value={room.value} onChoose={chooseRoom} onDrop={setDrop} />
      )}
      {/* A tap on it does nothing, and leaves the focus where it is. */}
      {tablet && touched && <div class="plan-film" onMouseDown={(e) => e.preventDefault()} />}
      {options && !(proposing && tablet) && <ArrangePanel docked={tablet} />}
      {proposing && <Proposals />}
      {checking && <ChecksPanel list={list} floor={floor} onShow={showTables} />}
      {touched && (
        <TablePanel
          lowered={!tablet && press.value === 'drag'}
          onCover={setCovered}
          svgRef={svg}
          // As the plan marks it: a table free of the minute shown has no mark.
          problem={!!marked[ctx.sel] && !(floor.live && !floor.live[ctx.sel])}
        />
      )}
    </div>
  );
}
