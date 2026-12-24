// One move drawn over the plan: all the rest dimmed, the table as it will be,
// each table to carry dark with its number, its place of arrival dashed and an
// arrow to it. It takes no touch: the plan under it pans and zooms.
import { MODULE } from '../../../tables/shape.js';
import { geometry } from '../../../tables/geom.js';
import { ROOMS } from '../../../plan/rooms.js';
import { ctx, env, resById } from '../../context.js';
import { peopleAt, recordsOf } from '../../../evening/groups.js';
import { groupName, peopleText, seatsText } from '../../plan/labels.js';
import { fontLoaded, textWidth } from '../../plan/measure.js';
import { outline } from '../../plan/outline.js';
import { chair } from '../../plan/Plan.jsx';
import { labelBox } from './moveShapes.js';

const FLOORS = ['saletta', 'rettangolare', 'quadrata'];
const box = ([x, y, width, height]) => ({ x, y, width, height });
const half = MODULE / 2;
/** How far a chair reaches out of its table, in cm. */
const CHAIR = 40;

/** The table as it will be, with the group it is for. */
function Made({ table, tables, g, name, carried, k }) {
  const r = table.p == null ? null : resById(table.p);
  const [x, y, w, h] = labelBox(g.m, carried);
  const title = r ? groupName(r.n) : name;
  const sub = r
    ? `${name}, ${peopleText(peopleAt(table, r, recordsOf(r.id, tables, table.s ?? -Infinity)))}`
    : seatsText(g.n);
  const upright = h > w;
  const [along, across] = upright ? [h, w] : [w, h];
  const size = (px, text, weight) => Math.min(px / k, (along - 12) / textWidth(text, weight), across * 0.4);
  const [cx, cy] = [x + w / 2, y + h / 2];
  return (
    <g class={'move-made ' + (FLOORS[g.r] ?? '')}>
      {g.ch.map((z, i) => (
        <rect key={i} class="chair" {...box(chair(z))} rx="9" />
      ))}
      <path class="top" d={outline(g.m, 12)} />
      <g transform={upright ? `rotate(-90 ${cx} ${cy})` : undefined}>
        <text class="title" x={cx} y={cy} dy="-0.1em" style={{ fontSize: size(26, title, 700) + 'px' }}>
          {title}
        </text>
        <text x={cx} y={cy} dy="1.25em" style={{ fontSize: size(15, sub, 600) + 'px' }}>
          {sub}
        </text>
      </g>
    </g>
  );
}

/** From the middle of a table to near the middle of its place, with its head. */
function Arrow({ from, to, k }) {
  const [x1, y1] = from.map((v) => v + half);
  const [x2, y2] = to.map((v) => v + half);
  const length = Math.hypot(x2 - x1, y2 - y1);
  const [dx, dy] = [(x2 - x1) / length, (y2 - y1) / length];
  const head = Math.min(26 / k, length * 0.6);
  const [bx, by] = [x2 - dx * head, y2 - dy * head];
  const side = head * 0.6;
  const point = `M${x2} ${y2}L${bx - dy * side} ${by + dx * side}L${bx + dy * side} ${by - dx * side}Z`;
  return (
    <g class="move-arrow">
      <path class="casing" d={`M${x1} ${y1}L${bx} ${by}${point}`} style={{ strokeWidth: 20 / k + 'px' }} />
      <path class="shaft" d={`M${x1} ${y1}L${bx} ${by}`} style={{ strokeWidth: 9 / k + 'px' }} />
      <path class="head" d={point} />
    </g>
  );
}

/** shapes of moveShapes; camera of the plan under the layer. */
export function MoveLayer({ shapes, camera: { x, y, k }, nameOf }) {
  void fontLoaded.value;
  const { made, carried } = shapes;
  const geometries = geometry(made, env());
  const left = Math.min(...ROOMS.map((r) => r.x));
  return (
    <svg class="plan move-layer" role="img" aria-label="Lo spostamento sulla pianta">
      <g style={{ transform: `scale(${k}) translate(${-x}px, ${-y}px)` }}>
        <rect class="move-dim" x={left - 3000} y={-3000} width="9000" height="8000" />
        {made.map((t, i) => (
          <Made key={i} table={t} tables={ctx.S.tables} g={geometries[i]} name={nameOf(t)} carried={carried} k={k} />
        ))}
        {carried.map(({ from, to, name }, i) => (
          <g key={i} class="move-carried">
            <rect class="arrival" {...box([to[0] + 8, to[1] + 8, MODULE - 16, MODULE - 16])} rx="12" />
            <rect class="source" {...box([from[0], from[1], MODULE, MODULE])} rx="12" />
            <text
              class="source-name"
              x={from[0] + half}
              // Past the chair of the dimmed table.
              y={from[1] + MODULE + CHAIR}
              dy="1.1em"
              style={{ fontSize: 22 / k + 'px' }}
            >
              {name}
            </text>
          </g>
        ))}
        {carried.map((m, i) => m.arrow && <Arrow key={i} from={m.from} to={m.to} k={k} />)}
        {carried.map(({ n, from }, i) => (
          <g key={i} class="move-number">
            <circle cx={from[0] + half} cy={from[1] + half} r={Math.min(17 / k, half * 0.8)} />
            <text x={from[0] + half} y={from[1] + half} dy="0.35em" style={{ fontSize: Math.min(20 / k, half) + 'px' }}>
              {n}
            </text>
          </g>
        ))}
      </g>
    </svg>
  );
}
