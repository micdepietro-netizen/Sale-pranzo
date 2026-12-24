// The distances of the printed plan, in centimeters: between neighboring tables
// of a room (red under the minimum) and, dashed, to the walls, up to 90 cm; no
// number covers a number, a table or a word.
import { allDistances, shownDistances } from './labels.js';
import { textWidth } from './measure.js';
import { wordBoxes } from './PaperMarks.jsx';

/** Size of the digits and height of the label around them. */
const FONT = 27;
const HIGH = 26;
/** Air between two numbers, which side by side would read as one. */
const AIR = 6;
/** How far from its line a label may go: a problem must be written somewhere. */
const NEAR = 40;
const FAR = 900;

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
 * The distances to write, each with the place of its number: where two collide
 * the problem, or else the smaller, stays.
 */
function written(geometry, settings, solid) {
  const taken = [...solid, ...wordBoxes()];
  return shownDistances(allDistances(geometry, settings), () => true).flatMap((d) => {
    const at = [d.x1, d.y1, d.x2, d.y2];
    const text = String(Math.round(d.cm));
    const width = textWidth(text, 700) * FONT + 6;
    const spot = place(at, width, taken, d.bad ? FAR : NEAR);
    if (!spot) return [];
    const [x, y, w, h] = spot.box;
    taken.push([x - AIR, y - AIR, w + 2 * AIR, h + 2 * AIR]);
    return [{ ...d, ...spot, at, text, width }];
  });
}

/** Short is a problem, red; only a distance to a wall is about a single table. */
const kind = ({ tables, bad }) => [bad && 'short', tables.length === 1 && 'wall'].filter(Boolean).join(' ');

export function PrintDistances({ geometry, settings, solid }) {
  const list = written(geometry, settings, solid);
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
        return <line key={i} class={d.bad ? 'short lead' : 'lead'} x1={d.x} y1={d.y} {...to} />;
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
