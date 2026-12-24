// What only the printed plan says about the building: the names of the rooms and
// of the entrances, the production area and the scale.
import { ENTRANCES, ROOMS } from '../../plan/rooms.js';
import { textWidth } from './measure.js';

const FLOORS = ['saletta', 'rettangolare', 'quadrata'];
const PRODUCTION = { x: 75, y: 545, width: 892, height: 390 };
const SCALE = { x: 150, y: 1430, length: 500 };

const line = (cls, text, x, y, size, anchor = 'start', weight = 500) => ({
  cls,
  text,
  x,
  y,
  size,
  anchor,
  weight,
});

const WORDS = [
  ...ROOMS.map((r, i) => line('room ' + FLOORS[i], `${r.name} · ${r.mq} m²`, ...r.lab.slice(0, 2), 42, r.lab[2], 700)),
  ...ENTRANCES.flatMap(({ name, lab: [x, y, anchor] }) => [
    line('mark', 'ingresso', x, y, 32, anchor),
    line('mark', name, x, y + 36, 32, anchor),
  ]),
  line('mark', 'pizzeria e bar (produzione)', 520, 745, 34, 'middle'),
  line('mark', '0', SCALE.x, SCALE.y - 30, 34),
  line('mark', '5 m', SCALE.x + SCALE.length, SCALE.y - 30, 34, 'middle'),
  line('mark', 'Misure rilevate in sala', SCALE.x, SCALE.y + 60, 30),
];

/** The rectangles, as [x, y, width, height], that the words take. */
export function wordBoxes() {
  return WORDS.map(({ text, x, y, size, anchor, weight }) => {
    const width = textWidth(text, weight) * size;
    const left = x - (anchor === 'end' ? width : anchor === 'middle' ? width / 2 : 0);
    return [left, y - size, width, size * 1.3];
  });
}

export function PaperMarks() {
  return (
    <g>
      <rect class="production" {...PRODUCTION} rx="14" />
      <g class="scale" transform={`translate(${SCALE.x} ${SCALE.y})`}>
        <rect width={SCALE.length} height="10" />
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <rect key={i} x={(i * SCALE.length) / 5 - 2} y="-14" width="4" height="24" />
        ))}
      </g>
      {WORDS.map(({ cls, text, x, y, size, anchor }) => (
        <text key={cls + text + y} class={cls} x={x} y={y} style={{ textAnchor: anchor, fontSize: size + 'px' }}>
          {text}
        </text>
      ))}
    </g>
  );
}
