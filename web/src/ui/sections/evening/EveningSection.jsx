// Serata: the evening at a chosen time, table by table, and its numbers.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { hhmm } from '../../../core/format.js';
import { useGlass } from '../../controls/glass.js';
import { Icon } from '../../controls/Icon.jsx';
import { Segmented } from '../../controls/Segmented.jsx';
import { ctx, resById, rev } from '../../context.js';
import { limit, roomCamera } from '../../plan/camera.js';
import { Plan } from '../../plan/Plan.jsx';
import { bindPlan } from '../../plan/pointer.js';
import { eveningCamera, eveningView, halfHoursOpen, section, wide } from '../../view.js';
import { useSize } from '../plan/PlanSection.jsx';
import { eveningData, halfHours, momentAt, numbers } from './data.js';
import { HalfHourTable } from './HalfHourTable.jsx';
import { Summary } from './Summary.jsx';
import { TablesOverTime } from './TablesOverTime.jsx';
import { TimeChart } from './TimeChart.jsx';

/** Space the floating controls take on the plan; see evening.css. */
const PHONE = { top: 120, right: 0, bottom: 208, left: 0 };
const TABLET = { top: 86, right: 340, bottom: 16, left: 16 };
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
  useEffect(() => {
    if (!playing) return;
    const slow = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = setInterval(
      () => {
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
  return [playing, toggle];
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

function ChartCard({ data, now }) {
  const glass = useGlass();
  const [playing, toggle] = usePlay(data.from, data.to);
  return (
    <div class="glass sheet evening-chart" role="group" aria-label="Persone sedute" ref={glass}>
      <button type="button" class="play" aria-label={playing ? 'Pausa' : 'Avvia animazione'} onClick={toggle}>
        <Icon name={playing ? 'pause' : 'play'} />
      </button>
      <TimeChart series={data.series} from={data.from} to={data.to} now={now} onChange={setTime} />
    </div>
  );
}

function Side({ value, children }) {
  const glass = useGlass();
  return (
    <div class="glass sheet evening-side" ref={glass}>
      <Segmented label="Vista" options={VIEWS.slice(1)} value={value} onChange={(v) => (eveningView.value = v)} />
      <div class="evening-side-body">{children}</div>
    </div>
  );
}

/** The plan at the chosen time: it pans and zooms, and nothing on it changes. */
function EveningPlan({ size, tablet, moment }) {
  const svg = useRef(null);
  const clear = (controls, safe) => controls + Math.max(MARGIN, safe);
  const area = tablet
    ? { w: size.w, h: size.h, ...TABLET }
    : {
        w: size.w,
        h: size.h,
        ...PHONE,
        top: clear(PHONE.top, size.safeTop),
        bottom: clear(PHONE.bottom, size.safeBottom),
      };
  const seenAs = (moved) => (moved ? limit(moved, area) : roomCamera(tablet ? 'all' : 2, area));
  const current = useRef(null);
  current.current = () => ({ area, camera: seenAs(eveningCamera.peek()) });
  useLayoutEffect(() => bindPlan(svg.current, () => current.current(), { still: true, view: eveningCamera }), []);
  // A turned screen starts again from the room.
  const shape = `${area.w} ${tablet}`;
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
  if (halfHoursOpen.value) {
    return <HalfHourTable rows={halfHours(data)} onBack={() => (halfHoursOpen.value = false)} />;
  }

  const tablet = wide.value;
  const chosen = eveningView.value;
  const shown = tablet && chosen === 'plan' ? 'tables' : chosen;
  const moment = momentAt(data, tNow);
  const onSim = (key, value) => {
    S.sim[key] = value;
    ctx.refresh();
  };
  const content =
    shown === 'summary' ? (
      <Summary numbers={lines} sim={S.sim} onSim={onSim} onHalfHours={() => (halfHoursOpen.value = true)} />
    ) : (
      <TablesOverTime rows={data.rows} from={data.from} to={data.to} now={tNow} />
    );
  const people = S.res.reduce((sum, r) => sum + Math.max(1, +r.p || 1), 0);

  return (
    <>
      {size && (tablet || shown === 'plan') && <EveningPlan size={size} tablet={tablet} moment={moment.tables} />}
      {!tablet && shown !== 'plan' && <div class={'evening-scroll ' + shown}>{content}</div>}
      <div class="top-row">
        {!tablet && shown === 'summary' ? (
          <Capsule key="name" title={S.name}>
            {S.res.length} {S.res.length === 1 ? 'gruppo' : 'gruppi'}, {people} persone
          </Capsule>
        ) : (
          <Capsule key="time" title={hhmm(tNow)}>
            {moment.seated} seduti
            {moment.waiting > 0 && (
              <>
                , <em>{moment.waiting} in attesa</em>
              </>
            )}
          </Capsule>
        )}
      </div>
      {tablet ? <Side value={shown}>{content}</Side> : <Views value={shown} />}
      {(tablet || shown !== 'summary') && <ChartCard data={data} now={tNow} />}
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
