// The plan of the three rooms. It draws only what it is given, so the screen,
// Serata and print can show different moments.
import { Component } from 'preact';
import { ENTRANCES, OBSTACLES, OPENINGS, ROOMS, RQ_DOORS } from '../../plan/rooms.js';
import { MODULE } from '../../tables/shape.js';
import { tableText } from './labels.js';
import { longestRun, outline } from './outline.js';

const FLOORS = ['saletta', 'rettangolare', 'quadrata'];
const box = ([x, y, width, height]) => ({ x, y, width, height });
const outer = (r) => [r.x - 25, r.y - 25, r.w + 50, r.h + 50];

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

function Building({ doorsOpen }) {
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
      <g class="walls">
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
      <path class="entrances" d="M1304 760v-60m-20 20l20-20 20 20M1345 1080h60m-20-20l20 20-20 20" />
    </g>
  );
}

function Zones({ zones }) {
  return zones.map((z, i) => (
    <g key={i} class="zone" data-zone={i}>
      <rect {...box([z[0] + 12, z[1] + 12, Math.max(0, z[2] - 24), Math.max(0, z[3] - 24)])} rx="14" />
      <text x={z[0] + z[2] / 2} y={z[1] + z[3] / 2} dy="0.35em" style={size(11.5, 6, z[2] - 24, z[3])}>
        libera
      </text>
    </g>
  ));
}

/** A chair drawn inside its zone, facing the table. */
function chair([x, y, w, h, side]) {
  if (side === 0) return [x + 20, y + h - 36, 40, 28];
  if (side === 2) return [x + 20, y + 8, 40, 28];
  if (side === 3) return [x + w - 36, y + 20, 28, 40];
  return [x + 8, y + 20, 28, 40];
}

/**
 * Font size of a line: px on screen at any zoom, but never more than fits in
 * the room there is, in centimeters. --u is the centimeters of one pixel.
 */
const size = (px, chars, length, max) => ({
  fontSize: `min(calc(var(--u) * ${px}px), ${Math.min(max, (length - 8) / (0.58 * chars)).toFixed(1)}px)`,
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

function Label({ modules, run, text }) {
  const [cx, cy] = middle(run);
  const turn = run.length > 1 && run[0][0] === run.at(-1)[0] ? `rotate(-90 ${cx} ${cy})` : undefined;
  const length = run.length * MODULE;
  if (modules.length === 1) {
    return (
      <text x={cx} y={cy} dy="0.35em" class="id" style={size(12.5, text.id.length, length, 36)}>
        {text.id}
      </text>
    );
  }
  // What a group name may take before it becomes too small to read.
  const room = Math.floor(length / 13) - (text.part ? text.part.length + 1 : 0);
  const name = text.group.length > room ? text.group.slice(0, room - 1).trimEnd() + '…' : text.group;
  const second = [name, text.part].filter(Boolean).join(' ');
  return (
    <g transform={turn}>
      <text
        x={cx}
        y={cy}
        dy={second ? '-0.08em' : '0.35em'}
        style={size(12.5, text.id.length + text.count.length + 1, length, 36)}
      >
        <tspan class="id">{text.id}</tspan> <tspan class="count">{text.count}</tspan>
      </text>
      {second && (
        <text x={cx} y={cy} dy="1.05em" class="group" style={size(10.5, second.length, length, 30)}>
          {second}
        </text>
      )}
    </g>
  );
}

function TableView({ view }) {
  const { modules, chairs, text, room } = view;
  const run = longestRun(modules);
  // The corner of the first module, where no text goes.
  const [lx, ly] = modules[0];
  return (
    <g class={'table ' + FLOORS[room]} data-table={text.id}>
      {chairs.map((z, i) => (
        <rect key={i} class="chair" {...box(chair(z))} rx="9" />
      ))}
      <path class="top" d={outline(modules, 12)} />
      <path class="joints" d={joints(modules, ...middle(run))} />
      <Label modules={modules} run={run} text={text} />
      {text.locked && (
        <g class="lock" transform={`translate(${lx + 4} ${ly + 4})`}>
          <title>fisso</title>
          <rect x="2" y="9" width="16" height="12" rx="3" />
          <path d="M5 9V6a5 5 0 0 1 10 0v3" />
        </g>
      )}
    </g>
  );
}

/** Redraws only when what it shows changes; tables are edited in place. */
class Table extends Component {
  shouldComponentUpdate(next) {
    return next.signature !== this.props.signature;
  }
  render({ view }) {
    return <TableView view={view} />;
  }
}

/** The tables other people are touching, with their name. */
function Others({ others, tables, geometry }) {
  return others.map((person, i) => {
    const at = person.sel ? tables.findIndex((t) => t.id === person.sel) : -1;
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

/**
 * camera is applied to one group, so moving the view never redraws a table.
 */
export function Plan({ tables, geometry, camera, resById, zones = [], others = [], doorsOpen = false }) {
  const { x, y, k } = camera;
  return (
    <svg class="plan" role="img" aria-label="Pianta delle tre sale con i tavoli">
      <g transform={`scale(${k}) translate(${-x} ${-y})`} style={{ '--u': 1 / k }}>
        <Building doorsOpen={doorsOpen} />
        <Zones zones={zones} />
        {tables.map((t, i) => {
          const g = geometry[i];
          const view = {
            modules: g.m,
            chairs: g.ch,
            text: tableText(t, g, tables, resById),
            room: Math.max(0, g.r),
          };
          return <Table key={i} view={view} signature={JSON.stringify(view)} />;
        })}
        <Others others={others} tables={tables} geometry={geometry} />
      </g>
    </svg>
  );
}
