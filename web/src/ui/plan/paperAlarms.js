// Where the "!" of the problem tables goes on paper: at its table, over no name,
// chair or lock of any table, no other table, word or mark.
import { MODULE } from '../../tables/shape.js';
import { LOCK } from './labels.js';
import { textWidth } from './measure.js';
import { longestRun } from './outline.js';

/** Radius of the mark with half of its ring, in pixels of the sheet. */
const RADIUS = 7.75;
/** How far from a corner of its table it may go, in centimeters. */
const REACH = 150;

/** What the name, the second line and the lock of a table take, as rectangles. */
function written({ modules, text, fit }, unit) {
  const run = longestRun(modules);
  const single = modules.length === 1;
  const cx = (run[0][0] + run.at(-1)[0] + MODULE) / 2;
  const cy = (run[0][1] + run.at(-1)[1] + MODULE) / 2;
  const name = Math.min(12.5 * unit, fit.name);
  // Under 9 px the second line is not drawn.
  const second = fit.group && fit.second >= 9 * unit ? Math.min(10.5 * unit, fit.second) : 0;
  const first = textWidth(text.id, 700) + (single ? 0 : textWidth(' ' + text.count, 500));
  // Small letters are drawn a few percent wider than measured.
  const width = 1.1 * Math.max(first * name, second && textWidth(fit.group, 500) * second);
  const top = second ? 1.2 * name : 0.65 * name;
  const shift = text.locked && !single ? LOCK / 2 : 0;
  const rects = [[cx - shift - width / 2, cy - top, width, top + (second ? 1.25 * second : 0.65 * name)]];
  if (text.locked) {
    const [x, y] = modules[0];
    const half = (run.length * MODULE) / 2;
    rects.push(single ? [x + MODULE - 14, y + 4, 12, 14] : [cx + half - LOCK, cy - 9, 16, 18]);
  }
  if (run.length < 2 || run[0][0] !== run.at(-1)[0]) return rects;
  // The label of a vertical table is turned, a quarter to the left.
  return rects.map(([x, y, w, h]) => [cx + (y - cy), cy - (x - cx) - w, h, w]);
}

/** Whether a circle of radius r around the point reaches into the rectangle. */
const reaches = (px, py, r, [x, y, w, h]) =>
  Math.hypot(px - Math.max(x, Math.min(px, x + w)), py - Math.max(y, Math.min(py, y + h))) < r;

/** The corners of a table: top left first, which is where the screen has it. */
function corners(modules) {
  return [
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1],
  ].map(([sx, sy]) => {
    const [x, y] = modules.reduce((a, b) => (((b[1] - a[1]) * sy || (b[0] - a[0]) * sx) < 0 ? b : a));
    return [x + (sx > 0 ? 0 : MODULE), y + (sy > 0 ? 0 : MODULE), -sx, -sy];
  });
}

/** The free place closest to a corner, or the top left one when there is none. */
function place(modules, taken, r) {
  const all = corners(modules);
  for (let away = 0; away <= REACH; away += 3) {
    for (const [x, y, outX, outY] of all) {
      // Outwards first, then around the corner.
      const out = Math.atan2(outY, outX);
      for (let step = 0; step < (away ? 16 : 1); step++) {
        const angle = out + (step % 2 ? -1 : 1) * Math.ceil(step / 2) * (Math.PI / 8);
        const px = x + away * Math.cos(angle);
        const py = y + away * Math.sin(angle);
        if (!taken.some((other) => reaches(px, py, r, other))) return [px, py];
      }
    }
  }
  return all[0].slice(0, 2);
}

/**
 * The marks of the views with a problem, in centimeters. solid are the chairs
 * and the words of the plan; unit is centimeters for each pixel of the sheet.
 * @returns {{id: string, x: number, y: number, box: number[]}[]}
 */
export function paperAlarms(views, solid, unit) {
  const r = RADIUS * unit;
  const taken = [...solid, ...views.flatMap((v) => written(v, unit))];
  const tops = views.map((v) => v.modules.map(([x, y]) => [x, y, MODULE, MODULE]));
  const marks = [];
  views.forEach((view, i) => {
    if (!view.problem) return;
    const others = tops.filter((_, j) => j !== i).flat();
    const [x, y] = place(view.modules, [...taken, ...others], r);
    const mark = { id: view.text.id, x, y, box: [x - r, y - r, 2 * r, 2 * r] };
    taken.push(mark.box);
    marks.push(mark);
  });
  return marks;
}
