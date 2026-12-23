// The distances of the printed plan, in centimeters: between neighboring tables
// of a room (red under the minimum) and, dashed, to the walls, up to 90 cm; no
// number covers a number, a table or a word.
import { nearest, rdist } from '../../core/geometry.js';
import { ROOMS } from '../../plan/rooms.js';
import { seatGap } from '../../plan/rules.js';
import { textWidth } from './measure.js';
import { wordBoxes } from './PaperMarks.jsx';

/** Longer distances are written only when they are a problem. */
const SHOWN = 90;
/** Size of the digits and height of the label around them. */
const FONT = 27;
const HIGH = 26;
/** How far from its line a label may go: a problem must be written somewhere. */
const NEAR = 40;
const FAR = 900;

function distances(geometry, gap) {
  const lines = [];
  for (let i = 0; i < geometry.length; i++) {
    for (let j = i + 1; j < geometry.length; j++) {
      const [a, b] = [geometry[i], geometry[j]];
      if (a.grp === b.grp || a.r !== b.r || rdist(a.bb, b.bb) >= 180) continue;
      let best = null;
      for (const u of a.fp) {
        for (const v of b.fp) {
          const q = nearest(u, v);
          if (!best || q[4] < best[4]) best = q;
        }
      }
      if (best && best[4] > 0) lines.push({ at: best, short: best[4] < gap - 0.5 });
    }
  }
  for (const { r, bb } of geometry) {
    if (r < 0) continue;
    const room = ROOMS[r];
    const [x, y, w, h] = bb;
    const [midX, midY] = [x + w / 2, y + h / 2];
    const walls = [
      [room.x, midY, x, midY, x - room.x],
      [x + w, midY, room.x + room.w, midY, room.x + room.w - x - w],
      [midX, room.y, midX, y, y - room.y],
      [midX, y + h, midX, room.y + room.h, room.y + room.h - y - h],
    ];
    for (const at of walls) if (at[4] >= 5) lines.push({ at, wall: true });
  }
  return lines;
}

const overlap = ([x, y, w, h], [u, v, m, n]) => x < u + m && u < x + w && y < v + n && v < y + h;

/** Whether the segment passes through the rectangle. */
function crosses([x1, y1, x2, y2], box) {
  for (let i = 0; i <= 20; i++) {
    if (overlap(box, [x1 + ((x2 - x1) * i) / 20, y1 + ((y2 - y1) * i) / 20, 0.1, 0.1])) return true;
  }
  return false;
}

/**
 * The free place for a label closest to the middle of its line, first across the
 * line, or null. taken are the rectangles already used.
 */
function place([x1, y1, x2, y2], width, taken, reach) {
  const across = Math.atan2(y2 - y1, x2 - x1) + Math.PI / 2;
  for (let r = 0; r <= reach; r += 3) {
    for (let step = 0; step < (r ? 24 : 1); step++) {
      const angle = across + (step % 2 ? -1 : 1) * Math.ceil(step / 2) * (Math.PI / 12);
      const x = (x1 + x2) / 2 + r * Math.cos(angle);
      const y = (y1 + y2) / 2 + r * Math.sin(angle);
      const box = [x - width / 2, y - HIGH / 2, width, HIGH];
      if (!taken.some((other) => overlap(box, other))) return { x, y, box };
    }
  }
  return null;
}

/**
 * The distances to write, each with the place of its number. The problems come
 * first, then the smaller ones, so that where two collide the smaller stays.
 */
function written(geometry, gap, solid) {
  const taken = [...solid, ...wordBoxes()];
  return distances(geometry, gap)
    .filter((d) => d.short || Math.round(d.at[4]) <= SHOWN)
    .sort((a, b) => !!b.short - !!a.short || a.at[4] - b.at[4])
    .flatMap((d) => {
      const text = String(Math.round(d.at[4]));
      const width = textWidth(text, 700) * FONT + 6;
      const spot = place(d.at, width, taken, d.short ? FAR : NEAR);
      if (!spot) return [];
      taken.push(spot.box);
      return [{ ...d, ...spot, text, width }];
    });
}

const kind = ({ wall, short }) => (wall ? 'wall' : short ? 'short' : undefined);

export function PrintDistances({ geometry, settings, solid }) {
  const list = written(geometry, seatGap(settings), solid);
  return (
    <g class="print-distances">
      {list.map((d, i) => {
        const [x1, y1, x2, y2] = d.at;
        return <line key={i} class={kind(d)} x1={x1} y1={y1} x2={x2} y2={y2} />;
      })}
      {/* A number moved off its line is tied back to it. */}
      {list.map((d, i) => {
        const [x1, y1, x2, y2] = d.at;
        if (crosses(d.at, d.box)) return null;
        const to = { x2: (x1 + x2) / 2, y2: (y1 + y2) / 2 };
        return <line key={i} class={d.short ? 'short lead' : 'lead'} x1={d.x} y1={d.y} {...to} />;
      })}
      {list.map((d, i) => (
        <g key={i} class={kind(d)}>
          <rect x={d.box[0]} y={d.box[1]} width={d.width} height={HIGH} rx="8" />
          <text x={d.x} y={d.y} dy="0.36em">
            {d.text}
          </text>
        </g>
      ))}
    </g>
  );
}
