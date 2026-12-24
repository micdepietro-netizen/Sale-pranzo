// Serata: the evening at a chosen time, table by table, and its numbers.
import { useEffect, useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import { hhmm } from '../../../core/format.js';
import { useGlass } from '../../controls/glass.js';
import { Icon } from '../../controls/Icon.jsx';
import { Segmented } from '../../controls/Segmented.jsx';
import { ctx, resById, rev } from '../../context.js';
import { drawnNow, floorGeometry, lateTables } from '../../plan/atMinute.js';
import { limit, roomCamera } from '../../plan/camera.js';
import { Plan } from '../../plan/Plan.jsx';
import { peopleText } from '../../plan/labels.js';
import { bindPlan } from '../../plan/pointer.js';
import { tabletSpace } from '../../plan/tablet.js';
import { choose, eveningNow, followPresent, isTimed, pickedMinute, presentMinute, shownMinute } from '../../moment.js';
import {
  compact,
  eveningCamera,
  eveningView,
  halfHoursOpen,
  moveCamera,
  narrow,
  section,
  shownMove,
  wide,
} from '../../view.js';
import { useSize } from '../plan/PlanSection.jsx';
import { eveningData, halfHours, momentAt, numbers } from './data.js';
import { HalfHourTable } from './HalfHourTable.jsx';
import { MoveCard } from './MoveCard.jsx';
import { MoveLayer } from './MoveLayer.jsx';
import { keyOf, movesNow } from './movesData.js';
import { MovesList } from './MovesList.jsx';
import { moveShapes } from './moveShapes.js';
import { realData, realHalfHours, realNumbers } from './real.js';
import { Summary } from './Summary.jsx';
import { TablesOverTime } from './TablesOverTime.jsx';
import { TimeChart } from './TimeChart.jsx';
import { useBox } from './useBox.js';
import { usePlay } from './usePlay.js';

/**
 * Space the floating controls take on the plan, see evening.css. On a phone part
 * of it grows with the text: rem is that part, in pixels of the usual text.
 */
const PHONE = { right: 0, left: 0 };
const PHONE_REM = { top: 120, bottom: 128 };
const PHONE_BOTTOM = 80;
/** The smallest scale of the first view of a phone. */
const MIN_SCALE = 0.28;
/** The scales of the view of one move, and the floor kept around it, in cm. */
const MOVE_SCALE = { min: 0.25, max: 1 };
const AROUND = 90;
const MARGIN = 12;
/** The tab bar of a tablet with its margin, and the card of a move not yet measured. */
const BAR = 90;
const CARD = 190;

/**
 * The minute of Serata, within the evening shown. An evening with nothing that
 * depends on the time starts an hour after the opening.
 */
function eveningMinute({ from, to }) {
  const { S, tNow } = ctx;
  const at = pickedMinute() ?? presentMinute() ?? (isTimed(S) ? shownMinute() : tNow);
  return Math.min(to, Math.max(from, at));
}

const VIEWS = [
  ['plan', 'Pianta'],
  ['tables', 'Tavoli'],
  ['summary', 'Riepilogo'],
  ['moves', 'Spostamenti'],
];

/** Another view leaves the move shown on the plan. */
function chooseView(view) {
  shownMove.value = null;
  eveningView.value = view;
}

function Capsule({ title, children }) {
  const glass = useGlass();
  return (
    <div class="glass capsule evening-capsule" ref={glass}>
      <b>{title}</b>
      <span>{children}</span>
    </div>
  );
}

/** The capsule of a chosen time, with the way back to now, as in Pianta. */
function ChosenCapsule({ at, present, children }) {
  const glass = useGlass();
  return (
    <div class="glass capsule evening-capsule chosen" ref={glass}>
      <span class="time-pill dark">
        <b>{hhmm(at)}</b>
        <small>scelta</small>
      </span>
      <span>{children}</span>
      <button type="button" class="time-back" aria-label={'Torna ad adesso, ' + hhmm(present)} onClick={followPresent}>
        <Icon name="rotate-ccw" />
        <small>{hhmm(present)}</small>
      </button>
    </div>
  );
}

function Views({ value }) {
  const glass = useGlass();
  return (
    <div class="glass evening-views" ref={glass}>
      <Segmented label="Vista" options={VIEWS} value={value} onChange={chooseView} />
    </div>
  );
}

function ChartCard({ data, now, strip }) {
  const glass = useGlass();
  const [playing, toggle, hold] = usePlay(data.from, data.to, () => eveningMinute(data), choose);
  return (
    <div
      class="glass sheet evening-chart"
      role="group"
      aria-label="Persone sedute"
      style={strip ? { width: strip + 'px' } : undefined}
      ref={glass}
    >
      <button type="button" class="play" aria-label={playing ? 'Pausa' : 'Avvia animazione'} onClick={toggle}>
        <Icon name={playing ? 'pause' : 'play'} />
      </button>
      <TimeChart series={data.series} from={data.from} to={data.to} now={now} onChange={choose} onHold={hold} />
    </div>
  );
}

function Side({ value, body, children }) {
  const glass = useGlass();
  return (
    <div class="glass sheet evening-side" ref={glass}>
      <Segmented label="Vista" options={VIEWS.slice(1)} value={value} onChange={chooseView} />
      <div class="evening-side-body" ref={body}>
        {children}
      </div>
    </div>
  );
}

/** The room left to the plan by the controls of the screen. */
function planSpace(size, tablet) {
  if (tablet) return tabletSpace(size.w, size.h, { small: compact.value, narrow: narrow.value });
  const clear = (controls, safe) => controls + Math.max(MARGIN, safe);
  const text = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;
  const area = {
    w: size.w,
    h: size.h,
    ...PHONE,
    top: clear(PHONE_REM.top * text, size.safeTop),
    bottom: clear(PHONE_BOTTOM + PHONE_REM.bottom * text, size.safeBottom),
  };
  return { area, view: null };
}

/** The view that shows the whole of a move, as large as it can be. */
function around([x, y, w, h], area) {
  const space = { w: area.w - area.left - area.right, h: area.h - area.top - area.bottom };
  const fit = Math.min(space.w / (w + 2 * AROUND), space.h / (h + 2 * AROUND));
  const k = Math.min(MOVE_SCALE.max, Math.max(MOVE_SCALE.min, fit));
  return { x: x + w / 2 - (area.left + space.w / 2) / k, y: y + h / 2 - (area.top + space.h / 2) / k, k };
}

/**
 * A plan of Serata: it pans and zooms, and nothing on it changes. moved keeps
 * the view the person chose, first() is the one without it.
 */
function EveningPlan({ area, tablet, moved, first, of, live, moment, children }) {
  const svg = useRef(null);
  const seenAs = (view) => (view ? limit(view, area) : first());
  const current = useRef(null);
  current.current = () => ({ area, camera: seenAs(moved.peek()) });
  useLayoutEffect(() => bindPlan(svg.current, () => current.current(), { still: true, view: moved }), [moved]);
  // A turned screen, or another move, starts again.
  const shape = `${area.w} ${tablet} ${compact.value} ${of}`;
  const seen = useRef(shape);
  useLayoutEffect(() => {
    if (seen.current !== shape) moved.value = null;
    seen.current = shape;
  }, [shape]);
  const view = seenAs(moved.value);
  const { S } = ctx;
  return (
    <>
      <Plan
        tables={S.tables}
        geometry={floorGeometry(live && live.flatMap((drawn, i) => (drawn ? [i] : [])))}
        camera={view}
        ease={!moved.value && !of}
        far={!tablet && view.k < 0.25}
        resById={resById}
        zones={S.zones}
        doorsOpen={S.p.doors}
        // With live the moment only says that nothing can be touched.
        moment={live ? S.tables.map(() => ({ state: 'free' })) : moment}
        live={live}
        svgRef={svg}
      />
      {children?.(view)}
    </>
  );
}

/** The plan with one move on it, and the card that tells it. */
function MovePlan({ size, tablet, entry, entries }) {
  // The plan leaves to the card the height it has.
  const [card, { h }] = useBox();
  const { area } = planSpace(size, tablet);
  const bar = tablet ? BAR : PHONE_BOTTOM + Math.max(0, size.safeBottom - MARGIN);
  const free = { ...area, bottom: bar + (h || CARD) + MARGIN };
  const nameOf = (t) => eveningNow().nameOf(t);
  const shapes = moveShapes(entry, ctx.S.tables, nameOf);
  return (
    <>
      {shapes.box && (
        <EveningPlan
          key={keyOf(entry)}
          area={free}
          tablet={tablet}
          moved={moveCamera}
          first={() => around(shapes.box, free)}
          of={keyOf(entry)}
          // The room as it is just before.
          live={drawnNow(entry.at - 1)}
        >
          {(view) => <MoveLayer shapes={shapes} camera={view} nameOf={nameOf} />}
        </EveningPlan>
      )}
      <MoveCard entry={entry} entries={entries} onShow={(key) => (shownMove.value = key)} cardRef={card} />
    </>
  );
}

function Empty() {
  return (
    <div class="empty evening-empty">
      <h2 class="empty-title">Nessuna prenotazione</h2>
      <p>La serata si vede quando ci sono i gruppi.</p>
      <button type="button" onClick={() => (section.value = 'bookings')}>
        Vai a Prenotazioni
      </button>
    </div>
  );
}

function Evening({ size }) {
  // ctx changes under the same props: read here too, to redraw.
  void rev.value;
  const { S, A, SIM } = ctx;
  const timed = isTimed(S);
  const present = presentMinute();
  // The only reading of the evening: the plan as it is, or, without times, the
  // simulation of the queue.
  const { data, lines } = useMemo(() => {
    if (!timed) {
      return {
        data: eveningData(SIM, S.tables, A.g, S.res),
        lines: numbers(
          SIM,
          S.res,
          A.g.reduce((sum, g) => sum + g.n, 0),
        ),
      };
    }
    const real = realData(S, A.g, eveningNow(), { now: present });
    return { data: real, lines: realNumbers(real, S) };
  }, [SIM, present]);
  const tNow = eveningMinute(data);
  useEffect(
    () => () => {
      halfHoursOpen.value = false;
    },
    [],
  );
  // Riepilogo is drawn again when the table closes: back where it was left.
  const list = useRef(null);
  const link = useRef(null);
  const left = useRef(null);
  const open = halfHoursOpen.value;
  useLayoutEffect(() => {
    if (open || left.current === null) return;
    link.current.querySelector('button').focus({ preventScroll: true });
    list.current.scrollTop = left.current;
    left.current = null;
  }, [open]);
  const openHalfHours = () => {
    left.current = list.current.scrollTop;
    halfHoursOpen.value = true;
  };
  if (open) {
    const rows = timed ? realHalfHours(data, S, A.g) : halfHours(data);
    return <HalfHourTable rows={rows} onBack={() => (halfHoursOpen.value = false)} />;
  }

  const tablet = wide.value;
  const chosen = eveningView.value;
  const shown = tablet && chosen === 'plan' ? 'tables' : chosen;
  // The moves are worked out only where they are seen.
  const entries = shown === 'moves' || shownMove.value ? movesNow() : [];
  const move = entries.find((e) => e.kind !== 'setup' && keyOf(e) === shownMove.value);
  const toDo = entries.filter((e) => e.kind !== 'setup' && !e.done).length;
  const moment = timed ? null : momentAt(data, tNow);
  const onSim = (key, value) => {
    // The time between two groups has a limit: more would count as missing.
    const long = key === 'reset' && !(+value >= 0 && +value <= 240);
    S.sim[key] = long ? String(Math.min(240, Math.max(0, +value || 0))) : value;
    ctx.refresh();
  };
  const showMove = (key) => {
    // Touched again, the line lets the whole plan come back.
    shownMove.value = shownMove.peek() === key ? null : key;
    if (!tablet) eveningView.value = 'plan';
  };
  let content;
  if (shown === 'summary') {
    content = (
      <Summary numbers={lines} sim={S.sim} timed={timed} onSim={onSim} linkRef={link} onHalfHours={openHalfHours} />
    );
  } else if (shown === 'moves') {
    content = <MovesList entries={entries} shown={shownMove.value} onShow={showMove} />;
  } else {
    content = <TablesOverTime rows={data.rows} from={data.from} to={data.to} now={tNow} late={lateTables(tNow)} />;
  }
  const people = S.res.reduce((sum, r) => sum + Math.max(1, +r.p || 1), 0);
  const seated = data.seated[tNow - data.from] || 0;

  let capsule;
  if (move) {
    capsule = (
      <Capsule key="move" title={hhmm(move.at)}>
        {move.done ? 'spostamento fatto' : 'spostamento da fare'}
      </Capsule>
    );
  } else if (shown === 'moves') {
    const count = toDo === 1 ? '1 spostamento da fare' : `${toDo || 'nessuno'} spostamenti da fare`;
    capsule = (
      // Without a present minute there is no time to tell.
      <Capsule key="moves" title={present === null ? 'Spostamenti' : hhmm(present)}>
        {toDo ? count : 'nessuno spostamento da fare'}
      </Capsule>
    );
  } else if (!tablet && shown === 'summary') {
    capsule = (
      <Capsule key="name" title={S.name}>
        {S.res.length} {S.res.length === 1 ? 'gruppo' : 'gruppi'}, {peopleText(people)}
      </Capsule>
    );
  } else {
    const who = (
      <>
        {seated} {seated === 1 ? 'seduto' : 'seduti'}
        {moment?.waiting > 0 && (
          <>
            , <em>{moment.waiting} in attesa</em>
          </>
        )}
      </>
    );
    capsule =
      present !== null && pickedMinute() !== null ? (
        <ChosenCapsule key="chosen" at={tNow} present={present}>
          {who}
        </ChosenCapsule>
      ) : (
        <Capsule key="time" title={hhmm(tNow)}>
          {who}
        </Capsule>
      );
  }
  const space = size && planSpace(size, tablet);
  const scrolls = !tablet && shown !== 'plan';

  return (
    <>
      {size && move && <MovePlan size={size} tablet={tablet} entry={move} entries={entries} />}
      {size && !move && (tablet || shown === 'plan') && (
        <EveningPlan
          key="plan"
          area={space.area}
          tablet={tablet}
          moved={eveningCamera}
          first={() => space.view ?? roomCamera(2, space.area, { min: MIN_SCALE, fromTop: true })}
          of=""
          live={timed ? drawnNow(tNow) : null}
          moment={moment?.tables}
        />
      )}
      {scrolls && (
        <div key={shown} class={'evening-scroll ' + shown} ref={list}>
          {content}
        </div>
      )}
      <div class="top-row">{capsule}</div>
      {tablet ? (
        <Side value={shown} body={list}>
          {content}
        </Side>
      ) : (
        <Views value={shown} />
      )}
      {!move && shown !== 'moves' && (tablet || shown !== 'summary') && (
        <ChartCard data={data} now={tNow} strip={tablet && compact.value && size ? space.strip : undefined} />
      )}
    </>
  );
}

export function EveningSection() {
  // Redraw when ctx changes.
  void rev.value;
  const [ref, size] = useSize();
  return (
    <div class="evening-section" ref={ref}>
      {ctx.S.res.length ? <Evening size={size} /> : <Empty />}
    </div>
  );
}
