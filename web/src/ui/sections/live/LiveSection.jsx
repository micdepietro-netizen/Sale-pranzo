// The section of the waiter: who has arrived and who has left. The plan is only
// looked at, and nothing of the planning can be changed from here.
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { toMinutes } from '../../../core/format.js';
import { bbox } from '../../../core/geometry.js';
import { standOf } from '../../../evening/stand.js';
import { ROOMS } from '../../../plan/rooms.js';
import { useGlass } from '../../controls/glass.js';
import { Panel } from '../../controls/Panel.jsx';
import { Segmented } from '../../controls/Segmented.jsx';
import { ctx, resById, rev } from '../../context.js';
import { connectionNote, othersOnEvening } from '../../live/state.js';
import { isTimed, presentMinute } from '../../moment.js';
import { drawnNow, floorGeometry, statesAt } from '../../plan/atMinute.js';
import { limit, reveal, roomCamera } from '../../plan/camera.js';
import { Plan } from '../../plan/Plan.jsx';
import { bindPlan } from '../../plan/pointer.js';
import { tabletSpace } from '../../plan/tablet.js';
import { useProblems } from '../../plan/useProblems.js';
import { compact, liveCamera, liveRoom, liveView, narrow, panel, wide } from '../../view.js';
import { EveningCapsule } from '../plan/EveningCapsule.jsx';
import { Rooms, useChecked, useSize } from '../plan/PlanSection.jsx';
import { LiveList, liveSummary } from './LiveList.jsx';
import { closeSheet, LiveSheet } from './LiveSheet.jsx';

/** Screen space of the controls of a phone: capsule and rooms above, the bar below. */
const PHONE = { top: 124, right: 0, bottom: 82, left: 0 };
const MARGIN = 12;
/** Less than this over a sheet is no place to bring a table to. */
const MIN_STRIP = 48;

const VIEWS = [
  ['plan', 'Pianta'],
  ['list', 'Elenco'],
];

function Views() {
  const glass = useGlass();
  return (
    <div class="glass live-views" ref={glass}>
      <Segmented
        label="Live"
        options={VIEWS}
        value={liveView.value}
        onChange={(view) => {
          panel.value = null;
          liveView.value = view;
        }}
      />
    </div>
  );
}

/** The record on the floor for the touched one, or -1 when it is gone. */
function touchedTable(open, indexes) {
  const { tables } = ctx.S;
  let i = tables.indexOf(open.table);
  // Another device sends a new copy of a table, with the same id.
  if (i < 0 && open.id) i = tables.findIndex((t) => t.id === open.id);
  if (i < 0 || !indexes || indexes.includes(i)) return i;
  // The minute has passed and another record stands in its place.
  const next = standOf(tables, tables[i]).find((t) => indexes.includes(tables.indexOf(t)));
  return next ? tables.indexOf(next) : -1;
}

/** The floor at the present minute; an evening of another day is seen as it opens. */
function floorNow() {
  const { S } = ctx;
  const at = presentMinute() ?? (toMinutes(S.sim.open) || 0);
  const states = isTimed(S) ? statesAt(at) : null;
  const indexes = states?.map((s) => s.i) ?? null;
  const all = floorGeometry(indexes);
  const floor = indexes ?? S.tables.map((_, i) => i);
  return { states, indexes: floor, all, live: states && drawnNow(at), geometry: floor.map((i) => all[i]) };
}

// A pan or a zoom: the view is where the person leaves it.
const byHand = {
  set value(moved) {
    liveCamera.value = { moved, lifted: null, glide: false };
  },
};
/** The app shows something; the view the person left stays under it. */
const lift = (lifted) => (liveCamera.value = { ...liveCamera.peek(), lifted, glide: true });

function chooseRoom(id) {
  closeSheet();
  liveRoom.value = id;
  liveCamera.value = { moved: null, lifted: null, glide: true };
}

function LivePlan({ floor, open, selected }) {
  const tablet = wide.value;
  const [ref, size] = useSize();
  const svg = useRef(null);
  const [covered, setCovered] = useState(0);
  const { S, A } = ctx;
  const { checked } = useChecked(A);
  const { wrong, list, marked } = useProblems(checked, floor);
  const seats = ROOMS.map((_, r) => floor.geometry.reduce((sum, g) => sum + (g.r === r ? g.n : 0), 0));
  const space = size && tablet ? tabletSpace(size.w, size.h, { small: compact.value, narrow: narrow.value }) : null;
  const base =
    space?.area ??
    (size && {
      w: size.w,
      h: size.h,
      ...PHONE,
      top: PHONE.top + Math.max(MARGIN, size.safeTop),
      bottom: PHONE.bottom + Math.max(MARGIN, size.safeBottom),
    });
  const sheet = !tablet && selected >= 0 && covered > 0;
  // A sheet that leaves no plan under the controls moves nothing.
  const room = !!base && base.h - base.top - covered >= MIN_STRIP;
  const area = base && sheet && room ? { ...base, bottom: Math.max(base.bottom, covered) } : base;
  const roomView = () => space?.view ?? roomCamera(liveRoom.peek(), base);
  const seen = () => {
    const { moved, lifted } = liveCamera.peek();
    const at = lifted ?? moved;
    return at ? limit(at, area) : roomView();
  };
  // Read here, so that a pan or a room chosen redraws.
  const { glide } = liveCamera.value;
  void liveRoom.value;
  const view = area && seen();

  const onTap = (i, keys) => {
    if (i < 0) return closeSheet();
    const t = ctx.S.tables[i];
    const state = floorNow().states?.find((s) => s.i === i);
    const res = (state ? state.who?.id : resById(t.p)?.id) ?? null;
    panel.value = { kind: 'live', table: t, id: t.id, res, close: closeSheet, focus: keys ? {} : undefined };
  };
  const current = useRef(null);
  current.current = { area, seen, roomView, onTap };
  useLayoutEffect(() => {
    if (!area) return;
    const now = () => {
      const { area, seen, roomView } = current.current;
      return { area, camera: seen(), room: roomView() };
    };
    const options = { still: true, view: byHand, onTap: (i, keys) => current.current.onTap(i, keys) };
    return bindPlan(svg.current, now, options);
  }, [!area]);

  // The view moves only for a table that its sheet would hide, and comes back.
  useLayoutEffect(() => {
    if (!open) {
      if (liveCamera.peek().lifted) lift(null);
      return;
    }
    if (!sheet || !room) return;
    const at = seen();
    const bb = floor.all[selected].bb;
    if ((bb[1] + bb[3] - at.y) * at.k <= base.h - covered) return;
    const to = reveal(at, bb, area);
    if (to !== at) lift(to);
  }, [!open, open && selected, sheet && covered]);

  const showTables = (indexes) => lift(reveal(seen(), bbox(indexes.map((i) => floor.all[i].bb)), area));

  return (
    <div class="plan-section live-section" ref={ref}>
      {area && (
        <Plan
          look
          tables={S.tables}
          geometry={floor.all}
          live={floor.live}
          camera={view}
          ease={glide}
          far={!tablet && view.k < 0.25}
          selected={selected}
          resById={resById}
          zones={S.zones}
          others={othersOnEvening().map(({ name, sel }) => ({ name, sel }))}
          problems={marked}
          doorsOpen={S.p.doors}
          svgRef={svg}
        />
      )}
      <div class="top-row">
        <EveningCapsule
          look
          wrong={wrong}
          notes={list.length - wrong.length}
          note={connectionNote()}
          onShow={showTables}
        />
        {!tablet && <Views />}
      </div>
      {!tablet && <Rooms seats={seats} away={false} value={liveRoom.value} onChoose={chooseRoom} />}
      {tablet && selected < 0 && (
        <Panel title="Live" subtitle={liveSummary()} docked>
          <div class="panel-content">
            <LiveList />
          </div>
        </Panel>
      )}
      {selected >= 0 && (
        <LiveSheet
          open={open}
          i={selected}
          g={floor.all[selected]}
          state={floor.states?.find((s) => s.i === selected) ?? null}
          onCover={setCovered}
          fallback={() => svg.current}
        />
      )}
    </div>
  );
}

function ListPage() {
  void rev.value;
  return (
    <div class="bookings live-page">
      <div class="bookings-main">
        <header class="bookings-head">
          <div class="bookings-title">
            <h1>Live</h1>
            <p>{liveSummary()}</p>
          </div>
          <Views />
        </header>
        <div class="bookings-list">
          <div class="bookings-column">
            <LiveList />
          </div>
        </div>
      </div>
    </div>
  );
}

export function LiveSection() {
  // Redraw when ctx changes.
  void rev.value;
  if (!wide.value && liveView.value === 'list') return <ListPage />;
  const floor = floorNow();
  const open = panel.value?.kind === 'live' ? panel.value : null;
  const selected = open ? touchedTable(open, floor.states && floor.indexes) : -1;
  return <LivePlan floor={floor} open={open} selected={selected} />;
}
