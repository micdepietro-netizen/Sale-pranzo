// Serata: the evening at a chosen time, table by table, and its numbers.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { hhmm } from '../../../core/format.js';
import { useGlass } from '../../controls/glass.js';
import { Icon } from '../../controls/Icon.jsx';
import { Segmented } from '../../controls/Segmented.jsx';
import { ctx, resById, rev } from '../../context.js';
import { limit, roomCamera } from '../../plan/camera.js';
import { Plan } from '../../plan/Plan.jsx';
import { peopleText } from '../../plan/labels.js';
import { bindPlan } from '../../plan/pointer.js';
import { tabletSpace } from '../../plan/tablet.js';
import { compact, eveningCamera, eveningView, halfHoursOpen, narrow, section, wide } from '../../view.js';
import { useSize } from '../plan/PlanSection.jsx';
import { eveningData, halfHours, momentAt, numbers } from './data.js';
import { HalfHourTable } from './HalfHourTable.jsx';
import { Summary } from './Summary.jsx';
import { TablesOverTime } from './TablesOverTime.jsx';
import { TimeChart } from './TimeChart.jsx';

/**
 * Space the floating controls take on the plan, see evening.css. On a phone part
 * of it grows with the text: rem is that part, in pixels of the usual text.
 */
const PHONE = { right: 0, left: 0 };
const PHONE_REM = { top: 120, bottom: 128 };
const PHONE_BOTTOM = 80;
/** The smallest scale of the first view of a phone. */
const MIN_SCALE = 0.28;
const MARGIN = 12;

const VIEWS = [
  ['plan', 'Pianta'],
  ['tables', 'Tavoli'],
  ['summary', 'Riepilogo'],
];

function setTime(t) {
  if (t === ctx.tNow) return;
  ctx.tNow = t;
  rev.value = rev.peek() + 1;
}

/** Walks the time on, 5 minutes at each step, until the end or a hidden page. */
function usePlay(from, to) {
  const [playing, setPlaying] = useState(false);
  const held = useRef(false);
  useEffect(() => {
    if (!playing) return;
    const slow = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = setInterval(
      () => {
        if (held.current) return;
        const next = Math.min(to, ctx.tNow + 5);
        setTime(next);
        if (next >= to) setPlaying(false);
      },
      slow ? 600 : 220,
    );
    const hidden = () => document.hidden && setPlaying(false);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', hidden);
    };
  }, [playing, to]);
  const toggle = () => {
    if (!playing && ctx.tNow >= to) setTime(from);
    setPlaying(!playing);
  };
  const hold = (on) => (held.current = on);
  return [playing, toggle, hold];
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

function Views({ value }) {
  const glass = useGlass();
  return (
    <div class="glass evening-views" ref={glass}>
      <Segmented label="Vista" options={VIEWS} value={value} onChange={(v) => (eveningView.value = v)} />
    </div>
  );
}

function ChartCard({ data, now, strip }) {
  const glass = useGlass();
  const [playing, toggle, hold] = usePlay(data.from, data.to);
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
      <TimeChart series={data.series} from={data.from} to={data.to} now={now} onChange={setTime} onHold={hold} />
    </div>
  );
}

function Side({ value, body, children }) {
  const glass = useGlass();
  return (
    <div class="glass sheet evening-side" ref={glass}>
      <Segmented label="Vista" options={VIEWS.slice(1)} value={value} onChange={(v) => (eveningView.value = v)} />
      <div class="evening-side-body" ref={body}>
        {children}
      </div>
    </div>
  );
}

/** The plan at the chosen time: it pans and zooms, and nothing on it changes. */
function EveningPlan({ size, tablet, moment }) {
  const svg = useRef(null);
  const clear = (controls, safe) => controls + Math.max(MARGIN, safe);
  const text = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;
  const space = tablet ? tabletSpace(size.w, size.h, { small: compact.value, narrow: narrow.value }) : null;
  const area = space
    ? space.area
    : {
        w: size.w,
        h: size.h,
        ...PHONE,
        top: clear(PHONE_REM.top * text, size.safeTop),
        bottom: clear(PHONE_BOTTOM + PHONE_REM.bottom * text, size.safeBottom),
      };
  const first = () => (space ? space.view : roomCamera(2, area, { min: MIN_SCALE, fromTop: true }));
  const seenAs = (moved) => (moved ? limit(moved, area) : first());
  const current = useRef(null);
  current.current = () => ({ area, camera: seenAs(eveningCamera.peek()) });
  useLayoutEffect(() => bindPlan(svg.current, () => current.current(), { still: true, view: eveningCamera }), []);
  // A turned screen starts again from the room.
  const shape = `${area.w} ${tablet} ${compact.value}`;
  const seen = useRef(shape);
  useLayoutEffect(() => {
    if (seen.current !== shape) eveningCamera.value = null;
    seen.current = shape;
  }, [shape]);
  const view = seenAs(eveningCamera.value);
  const { S, A } = ctx;
  return (
    <Plan
      tables={S.tables}
      geometry={A.g}
      camera={view}
      ease={!eveningCamera.value}
      far={!tablet && view.k < 0.25}
      resById={resById}
      zones={S.zones}
      doorsOpen={S.p.doors}
      moment={moment}
      svgRef={svg}
    />
  );
}

function Empty() {
  return (
    <div class="evening-empty">
      <h2>Nessuna prenotazione</h2>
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
  const { S, A, SIM, tNow } = ctx;
  // The only reading of the simulation.
  const { data, lines } = useMemo(
    () => ({
      data: eveningData(SIM, S.tables, A.g, S.res),
      lines: numbers(
        SIM,
        S.res,
        A.g.reduce((sum, g) => sum + g.n, 0),
      ),
    }),
    [SIM],
  );
  useEffect(() => () => (halfHoursOpen.value = false), []);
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
    return <HalfHourTable rows={halfHours(data)} onBack={() => (halfHoursOpen.value = false)} />;
  }

  const tablet = wide.value;
  const chosen = eveningView.value;
  const shown = tablet && chosen === 'plan' ? 'tables' : chosen;
  const moment = momentAt(data, tNow);
  const onSim = (key, value) => {
    // The time between two groups has a limit: more would count as missing.
    const long = key === 'reset' && !(+value >= 0 && +value <= 240);
    S.sim[key] = long ? String(Math.min(240, Math.max(0, +value || 0))) : value;
    ctx.refresh();
  };
  const content =
    shown === 'summary' ? (
      <Summary numbers={lines} sim={S.sim} onSim={onSim} linkRef={link} onHalfHours={openHalfHours} />
    ) : (
      <TablesOverTime rows={data.rows} from={data.from} to={data.to} now={tNow} />
    );
  const people = S.res.reduce((sum, r) => sum + Math.max(1, +r.p || 1), 0);

  return (
    <>
      {size && (tablet || shown === 'plan') && <EveningPlan size={size} tablet={tablet} moment={moment.tables} />}
      {!tablet && shown !== 'plan' && (
        <div key={shown} class={'evening-scroll ' + shown} ref={list}>
          {content}
        </div>
      )}
      <div class="top-row">
        {!tablet && shown === 'summary' ? (
          <Capsule key="name" title={S.name}>
            {S.res.length} {S.res.length === 1 ? 'gruppo' : 'gruppi'}, {peopleText(people)}
          </Capsule>
        ) : (
          <Capsule key="time" title={hhmm(tNow)}>
            {moment.seated} {moment.seated === 1 ? 'seduto' : 'seduti'}
            {moment.waiting > 0 && (
              <>
                , <em>{moment.waiting} in attesa</em>
              </>
            )}
          </Capsule>
        )}
      </div>
      {tablet ? (
        <Side value={shown} body={list}>
          {content}
        </Side>
      ) : (
        <Views value={shown} />
      )}
      {(tablet || shown !== 'summary') && (
        <ChartCard
          data={data}
          now={tNow}
          strip={
            tablet && compact.value && size
              ? tabletSpace(size.w, size.h, { small: true, narrow: narrow.value }).strip
              : undefined
          }
        />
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
