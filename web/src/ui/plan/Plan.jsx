// The plan of the three rooms. It draws only what it is given, so the screen,
// Serata and print can show different moments.
import { Component } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { ENTRANCES, OBSTACLES, OPENINGS, ROOMS, RQ_DOORS } from '../../plan/rooms.js';
import { MODULE } from '../../tables/shape.js';
import {
  fitLabel,
  fitSingle,
  LOCK,
  markCorner,
  momentText,
  peopleText,
  pillSize,
  seatsText,
  tableText,
} from './labels.js';
import { fontLoaded, textWidth } from './measure.js';
import { longestRun, outline, chairLength } from './outline.js';
import { paperAlarms } from './paperAlarms.js';
import { PaperMarks, wordBoxes } from './PaperMarks.jsx';
import { PrintDistances } from './PrintDistances.jsx';

const FLOORS = ['saletta', 'rettangolare', 'quadrata'];
const box = ([x, y, width, height]) => ({ x, y, width, height });
const outer = (r) => [r.x - 25, r.y - 25, r.w + 50, r.h + 50];

/** On paper: the whole building, and centimeters for each pixel of the label sizes. */
const PAPER = { viewBox: '40 -15 2345 1610', unit: 3 };

/** The part of rectangle a that lies on rectangle b. */
function clip(a, b) {
  const x = Math.max(a[0], b[0]);
  const y = Math.max(a[1], b[1]);
  return [x, y, Math.min(a[0] + a[2], b[0] + b[2]) - x, Math.min(a[1] + a[3], b[1] + b[3]) - y];
}

/** Gaps in the walls, with the room whose floor shows through. */
const GAPS = [
  [OPENINGS[0], 1],
  [OPENINGS[1], 1],
  [OPENINGS[2], 1],
  ...ENTRANCES.map((e) => {
    const room = e.reach.at(-1) === 2 ? 2 : 1;
    return [clip(e.gap, outer(ROOMS[room])), room];
  }),
];

function Building({ doorsOpen, children }) {
  return (
    <g>
      <g class="walls">
        {ROOMS.map((r) => (
          <rect key={r.k} {...box(outer(r))} rx="12" />
        ))}
      </g>
      {ROOMS.map((r, i) => (
        <rect key={r.k} class={'floor ' + FLOORS[i]} {...box([r.x, r.y, r.w, r.h])} rx="3" />
      ))}
      {GAPS.map(([gap, room], i) => (
        <rect key={i} class={'floor ' + FLOORS[room]} {...box(gap)} />
      ))}
      {children}
      <g class="walls pillars">
        {OBSTACLES.map((o, i) => (
          <rect key={i} {...box(o)} />
        ))}
      </g>
      {RQ_DOORS.map((d, i) =>
        doorsOpen ? (
          <path key={i} class="door-open" d={`M${d[0]} ${d[1] + 12}q${d[2] / 2} 60 ${d[2]} 0`} />
        ) : (
          <rect key={i} class="door" {...box(d)} rx="6" />
        ),
      )}
      <path class="entrances" d={ENTRANCES.map((e) => e.arrow).join('')} />
    </g>
  );
}

/** Where a free zone says it is free, at the size used on paper. */
function zoneWord([x, y, w, h]) {
  const width = textWidth('libera', 500);
  const size = Math.min(11.5 * PAPER.unit, (w - 8) / width);
  return [x + w / 2 - (width * size) / 2, y + h / 2 - size * 0.65, width * size, size * 1.3];
}

/** still: on paper, in Serata and in Live a zone is only drawn. under: Tab passes it. */
function Zones({ zones, paper, still, under }) {
  return zones.map((z, i) => (
    <g
      key={i}
      class="zone"
      data-zone={paper ? undefined : i}
      {...(!still && {
        tabindex: under ? '-1' : '0',
        role: 'button',
        'aria-label': `Zona libera ${i + 1}, Canc per eliminarla`,
      })}
    >
      <rect class="casing" {...box(z)} rx="14" />
      <rect {...box(z)} rx="14" />
      <text
        x={z[0] + z[2] / 2}
        y={z[1] + z[3] / 2}
        dy="0.35em"
        style={size(11.5, (z[2] - 8) / textWidth('libera', 500))}
      >
        libera
      </text>
    </g>
  ));
}

/** A chair drawn in the middle of its zone, facing the table; narrower where seats are close. */
export function chair([x, y, w, h, side]) {
  const length = side % 2 ? h : w;
  const wide = chairLength(40, length);
  const off = (length - wide) / 2;
  if (side === 0) return [x + off, y + h - 36, wide, 28];
  if (side === 2) return [x + off, y + 8, wide, 28];
  if (side === 3) return [x + w - 36, y + off, 28, wide];
  return [x + 8, y + off, 28, wide];
}

/** Font size of a line: px on screen at any zoom, but never more than max centimeters. */
const size = (px, max) => ({ fontSize: `min(calc(var(--u) * ${px}px), ${max.toFixed(1)}px)` });

/**
 * A group line is not drawn under 9 px, and the name then takes the middle. CSS
 * decides it from --u, so zooming redraws no table.
 */
const groupSize = (max) => ({
  fontSize: `clamp(0px, calc((${max.toFixed(1)}px - var(--u) * 9px) * 1000), min(calc(var(--u) * 10.5px), ${max.toFixed(1)}px))`,
});
const nameShift = (max) => ({
  transform: `translateY(clamp(0em, calc((var(--u) * 9px - ${max.toFixed(1)}px) * 1000), 0.55em))`,
});

/** Ticks where one module meets the next, away from the label. */
function joints(modules, cx, cy) {
  let d = '';
  modules.forEach(([x, y], i) => {
    for (const [u, v] of modules.slice(i + 1)) {
      const across = y === v && Math.abs(x - u) === MODULE;
      if (!across && !(x === u && Math.abs(y - v) === MODULE)) continue;
      const jx = across ? Math.max(x, u) : x + MODULE / 2;
      const jy = across ? y + MODULE / 2 : Math.max(y, v);
      if (Math.abs(jx - cx) < 90 && Math.abs(jy - cy) < 90) continue;
      d += across ? `M${jx} ${y + 4}v7M${jx} ${y + MODULE - 11}v7` : `M${x + 4} ${jy}h9M${x + MODULE - 13} ${jy}h9`;
    }
  });
  return d;
}

/** Center of a run of modules. */
const middle = (run) => [(run[0][0] + run.at(-1)[0] + MODULE) / 2, (run[0][1] + run.at(-1)[1] + MODULE) / 2];

/**
 * "8 posti", where the word goes when the label would touch the edges: that is,
 * from fit.unit centimeters for each pixel on.
 */
function Count({ count, unit }) {
  const [number, word] = count.split(' ');
  return (
    <tspan class="count">
      {number}
      {word && (
        <tspan class="unit" style={{ fontSize: `clamp(0px, calc((${unit} - var(--u)) * 1000px), 1em)` }}>
          {' ' + word}
        </tspan>
      )}
    </tspan>
  );
}

/** The two lines of a table: the name, and under it the group or the people. */
function Lines({ x, y, fit, children }) {
  return (
    <>
      <text
        x={x}
        y={y}
        dy={fit.group ? '-0.2em' : '0.35em'}
        style={{ ...size(12.5, fit.name), ...(fit.group && nameShift(fit.second)) }}
      >
        {children}
      </text>
      {fit.group && (
        <text x={x} y={y} dy="0.95em" class="group" style={groupSize(fit.second)}>
          {fit.group}
        </text>
      )}
    </>
  );
}

function Label({ modules, run, text, fit }) {
  const [cx, cy] = middle(run);
  if (modules.length === 1) {
    return (
      <Lines x={cx} y={cy} fit={fit}>
        <tspan class="id">{text.id}</tspan>
      </Lines>
    );
  }
  const vertical = run.length > 1 && run[0][0] === run.at(-1)[0];
  const half = (run.length * MODULE) / 2;
  // The lock has the end of the run for itself.
  const x = text.locked ? cx - LOCK / 2 : cx;
  return (
    <g transform={vertical ? `rotate(-90 ${cx} ${cy})` : undefined}>
      <Lines x={x} y={cy} fit={fit}>
        <tspan class="id">{text.id}</tspan> <Count count={text.count} unit={fit.unit} />
      </Lines>
      {text.locked && <Lock x={cx + half - LOCK} y={cy - 9} turn={vertical ? 90 : 0} />}
    </g>
  );
}

/** A small padlock, 16 by 18, upright also on a turned table. */
function Lock({ x, y, turn, scale = 1 }) {
  return (
    <g class="lock" transform={`translate(${x} ${y}) rotate(${turn} 8 9) scale(${scale})`}>
      <title>fisso</title>
      <rect x="1" y="8" width="14" height="10" rx="2.5" />
      <path d="M4 8V5.5a4 4 0 0 1 8 0V8" />
    </g>
  );
}

/**
 * The distances to write, of the size they have on screen at any zoom: red when
 * too narrow, dark on the touched table, plain on the rest of the road.
 */
function Distances({ distances, selected, k }) {
  return (
    <g class="distances" role="group" aria-label="Distanze">
      {distances.map((d) => {
        const kind = d.bad ? 'bad' : d.tables.includes(selected) ? 'own' : 'plain';
        const { w, h } = pillSize(d.bad, k);
        const x = (d.x1 + d.x2) / 2;
        const y = (d.y1 + d.y2) / 2;
        // A short line under a plain number only crosses it.
        const line = kind !== 'plain' || Math.hypot(d.x2 - d.x1, d.y2 - d.y1) * k >= 26;
        return (
          <g key={[d.x1, d.y1, d.x2, d.y2].join()} class={`distance ${kind}${k > 0.5 ? ' near' : ''}`}>
            {line && <line x1={d.x1} y1={d.y1} x2={d.x2} y2={d.y2} />}
            <g style={{ transform: `translate(${x}px, ${y}px) scale(var(--u))` }}>
              {kind !== 'plain' && <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={h / 2} />}
              <text dy="0.35em">{Math.round(d.cm)}</text>
            </g>
          </g>
        );
      })}
    </g>
  );
}

/**
 * The "!" of the tables with a problem. Above every table, so nothing covers it.
 * On screen it is of one size at any zoom, over a corner no number touches.
 */
function Alarms({ tables, geometry, problems, live, distances, k }) {
  return geometry.map((g, i) => {
    if (!problems[i] || (live && !live[i])) return null;
    const { x, y, dx, dy } = markCorner(g.m, distances, k, { locked: !!tables[i].lock });
    const style = { transform: `translate(${x}px, ${y}px) scale(var(--u))` };
    return <Alarm key={i} of={g.id} at={[dx, dy]} style={style} />;
  });
}

/** On paper the place is an attribute: the saved file copies no transform from a hidden view. */
function PaperAlarms({ marks }) {
  return marks.map(({ id, x, y }) => (
    <Alarm key={id} of={id} at={[0, 0]} transform={`translate(${x} ${y}) scale(${PAPER.unit})`} />
  ));
}

function Alarm({ of, at: [x, y], ...placed }) {
  return (
    <g class="alarm" data-of={of} aria-hidden="true" {...placed}>
      <circle cx={x} cy={y} r="7" />
      <text x={x} y={y} dy="0.35em">
        !
      </text>
    </g>
  );
}

/** What a screen reader says of a table. count is "10", "6/8" or "8 posti". */
function nameOf({ id, group, part, count, locked }, problem) {
  const [people, seats] = count.split('/');
  // A count of seats has its word; one of people is a number, or two.
  const size = count.includes(' ') ? [count] : [peopleText(people), seats && seatsText(+seats)];
  const wrong = problem && `problema: ${problem}`;
  return [id, group, ...size, part, locked && 'fisso', wrong].filter(Boolean).join(', ');
}

/** What makes a drawn table a thing of the screen. A still one cannot be touched. */
const attributes = (index, { id, text, on, still, under, problem }) => ({
  'data-table': id,
  'data-index': index,
  role: still ? 'img' : 'button',
  tabindex: still ? undefined : under ? '-1' : '0',
  'aria-pressed': still ? undefined : on ? 'true' : 'false',
  'aria-label': text.say ?? nameOf(text, problem),
});

function TableView({ view, index, paper }) {
  const { modules, chairs, text, fit, room, free, reset, on, problem } = view;
  const run = longestRun(modules);
  const [x, y] = modules[0];
  return (
    <g
      class={`table ${FLOORS[room] ?? 'outside'}${free ? ' free' : ''}${reset ? ' reset' : ''}${on ? ' on' : ''}${problem ? ' bad' : ''}`}
      {...(!paper && attributes(index, view))}
    >
      {/* Around the white of the touched table, and under its chairs. */}
      {on && problem && <path class="warning" d={outline(modules, 12)} />}
      {/* The white around the touched table, under its chairs. */}
      {on && <path class="halo" d={outline(modules, 12)} />}
      {chairs.map((z, i) => (
        <rect key={i} class="chair" {...box(chair(z))} rx="9" />
      ))}
      {!on && problem && <path class="warning" d={outline(modules, 12)} />}
      <path class="top" d={outline(modules, 12)} />
      <path class="joints" d={joints(modules, ...middle(run))} />
      <Label modules={modules} run={run} text={text} fit={fit} />
      {/* On a single module the lock goes in a corner. */}
      {text.locked && modules.length === 1 && <Lock x={x + MODULE - 14} y={y + 4} turn={0} scale={0.75} />}
    </g>
  );
}

/** What a table shows; the signature of this decides whether it is redrawn. */
function viewOf(t, g, tables, resById, on, { moment, live, problem, paper }) {
  const text = live?.text ?? (moment ? momentText(g, moment) : tableText(t, g, tables, resById, paper));
  const length = longestRun(g.m).length * MODULE;
  const fit = g.m.length === 1 ? fitSingle(text, textWidth) : fitLabel(text, length, text.locked, textWidth);
  // Name and seats at 12.5 px, with 4 px of air on each side.
  const width = textWidth(text.id, 700) + textWidth(' ' + text.count, 500);
  fit.unit = ((length - (text.locked ? LOCK : 0)) / (12.5 * width + 8)).toFixed(3);
  let free = moment ? moment.state === 'free' : t.p == null || !resById(t.p);
  let reset = moment?.state === 'reset';
  if (live) ({ free = false, reset = false } = live);
  const still = !!moment;
  // A group past its time is as red as a problem, without the mark of one.
  const wrong = problem || (live?.late ? 'in ritardo' : problem);
  return { id: g.id, modules: g.m, chairs: g.ch, text, fit, room: g.r, free, reset, on, still, problem: wrong };
}

/** Redraws only when what it shows changes; tables are edited in place. */
class Table extends Component {
  shouldComponentUpdate(next) {
    return next.signature !== this.props.signature || next.index !== this.props.index;
  }
  render({ view, index, paper }) {
    return <TableView view={view} index={index} paper={paper} />;
  }
}

/** The tables other people are touching, with their name. */
function Others({ others, tables, geometry, live }) {
  return others.map((person, i) => {
    let at = person.sel ? tables.findIndex((t) => t.id === person.sel) : -1;
    // A table touched at another minute is not on this floor.
    if (live && !live[at]) at = -1;
    if (at < 0) return null;
    const [x, y, w, h] = geometry[at].bb;
    return (
      <g key={i} class="other">
        <rect {...box([x - 8, y - 8, w + 16, h + 16])} rx="12" />
        <text x={x} y={y - 16}>
          {person.name}
        </text>
      </g>
    );
  });
}

/** Drawing the touched table last moves it in the page, which drops its focus. */
function useKeptFocus() {
  const ref = useRef(null);
  const active = document.activeElement;
  const focused = ref.current?.contains(active) ? active : null;
  const visible = focused?.matches(':focus-visible');
  useLayoutEffect(() => {
    // Only when it was dropped: the panel may have taken it meanwhile.
    if (focused?.isConnected && document.activeElement === document.body) {
      focused.focus({ preventScroll: true, focusVisible: visible });
    }
  });
  return ref;
}

/**
 * camera is applied to one group, so moving the view never redraws a table; with
 * ease it glides there. selected is the index of the touched table, drawn above
 * the others. far widens the space between name and count, which small labels
 * lose. With moment, one entry for each table, it shows that moment of the
 * evening and its tables cannot be touched. problems says what is wrong with
 * each table, by index; distances are those to write. With road the floors fade
 * and passages, an image of the building, is drawn on them, faded out while
 * fading and faded while stale. print, the settings, draws the whole building
 * for paper, with its distances, names and scale, and nothing to touch; camera
 * and distances are then not used. With live, of atMinute.js, only the tables
 * with an entry are drawn, each as its entry says. look: nothing on it can be
 * changed, so a free zone is only drawn. under: it lies under the card of a
 * table, where Tab does not go.
 */
export function Plan({
  tables,
  geometry,
  camera,
  resById,
  zones = [],
  draft = null,
  others = [],
  doorsOpen = false,
  selected = -1,
  ease = false,
  far = false,
  problems = [],
  distances = [],
  road = false,
  passages = null,
  stale = false,
  fading = false,
  svgRef,
  moment,
  live = null,
  print,
  look = false,
  under = false,
}) {
  const paper = !!print;
  const { x, y, k } = paper ? { x: 0, y: 0, k: 1 / PAPER.unit } : camera;
  // Measure again when the font arrives.
  void fontLoaded.value;
  const kept = useKeptFocus();
  const order = tables.map((_, i) => i).filter((i) => !live || live[i]);
  const top = order.indexOf(selected);
  if (top >= 0) order.push(...order.splice(top, 1));
  const views = tables.map((t, i) => {
    if (live && !live[i]) return null;
    const drawing = { moment: moment?.[i], live: live?.[i], problem: problems[i], paper };
    const view = viewOf(t, geometry[i], tables, resById, i === selected, drawing);
    // In the view, so that the table is drawn again when the card opens or closes.
    return under ? { ...view, under } : view;
  });
  const chairs = paper ? geometry.flatMap((g) => g.ch.map(chair)) : [];
  const words = paper ? [...zones.map(zoneWord), ...wordBoxes()] : [];
  const marks = paper ? paperAlarms(views, [...chairs, ...words], PAPER.unit) : [];
  return (
    <svg
      class={`plan${far ? ' far' : ''}${moment ? ' still' : ''}${(moment || live) && !paper ? ' timed' : ''}${road ? ' road' : ''}`}
      role="group"
      aria-label="Pianta delle tre sale con i tavoli"
      tabindex={moment || paper ? undefined : under ? '-1' : '0'}
      viewBox={paper ? PAPER.viewBox : undefined}
      ref={(e) => {
        kept.current = e;
        if (svgRef) svgRef.current = e;
      }}
    >
      <g
        class={ease ? 'ease' : undefined}
        style={{ '--u': 1 / k, transform: print ? undefined : `scale(${k}) translate(${-x}px, ${-y}px)` }}
      >
        <Building doorsOpen={doorsOpen}>
          {road && passages && (
            <image
              class={`passages${stale ? ' stale' : ''}${fading ? ' away' : ''}`}
              href={passages}
              width="2400"
              height="1600"
              preserveAspectRatio="none"
            />
          )}
        </Building>
        <Zones zones={zones} paper={paper} still={paper || !!moment || look} under={under} />
        {order.map((i) => (
          <Table key={i} index={i} view={views[i]} paper={paper} signature={JSON.stringify(views[i])} />
        ))}
        {draft && (
          <g class="zone">
            <rect {...box(draft)} rx="14" />
          </g>
        )}
        {!paper && <Distances distances={distances} selected={selected} k={k} />}
        {!paper && <Alarms {...{ tables, geometry, problems, live, distances, k }} />}
        <Others others={others} tables={tables} geometry={geometry} live={live} />
        {paper && <PaperMarks />}
        {paper && (
          <PrintDistances
            geometry={geometry}
            settings={print}
            solid={[...geometry.flatMap((g) => g.m), ...chairs, ...zones.map(zoneWord), ...marks.map((m) => m.box)]}
          />
        )}
        {/* Over the lines of the distances too. */}
        {paper && <PaperAlarms marks={marks} />}
      </g>
    </svg>
  );
}
