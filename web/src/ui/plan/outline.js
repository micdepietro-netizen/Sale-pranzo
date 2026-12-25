// The outline of a table made of square modules, with rounded corners.
import { MODULE } from '../../tables/shape.js';

/** The length of a chair on a seat of `length`: narrower where the seats are close. */
export const chairLength = (most, length) => Math.min(most, 0.75 * length);

/** SVG path around the modules [x, y, w, h], which touch side by side. */
export function outline(modules, radius) {
  // Sides run clockwise, so the two copies of a shared side cancel out.
  const sides = new Map();
  for (const [x, y] of modules) {
    const corners = [
      [x, y],
      [x + MODULE, y],
      [x + MODULE, y + MODULE],
      [x, y + MODULE],
    ];
    corners.forEach((from, i) => {
      const to = corners[(i + 1) % 4];
      if (!sides.delete(`${to} ${from}`)) sides.set(`${from} ${to}`, [from, to]);
    });
  }
  const next = new Map([...sides.values()].map(([from, to]) => [String(from), to]));
  const points = [[...sides.values()][0][0]];
  while (points.length < next.size) points.push(next.get(String(points.at(-1))));
  const turns = points.filter((p, i) => {
    const a = points.at(i - 1);
    const b = points[(i + 1) % points.length];
    return (p[0] - a[0]) * (b[1] - p[1]) !== (p[1] - a[1]) * (b[0] - p[0]);
  });
  const toward = (p, q) => {
    const f = radius / Math.hypot(q[0] - p[0], q[1] - p[1]);
    return `${p[0] + f * (q[0] - p[0])} ${p[1] + f * (q[1] - p[1])}`;
  };
  return (
    turns
      .map((p, i) => {
        const before = toward(p, turns.at(i - 1));
        return `${i ? 'L' : 'M'}${before}Q${p[0]} ${p[1]} ${toward(p, turns[(i + 1) % turns.length])}`;
      })
      .join('') + 'Z'
  );
}

/**
 * The longest straight row or column of modules, where the label goes. The arm
 * of an L or a U can be longer than the side the shape is built from.
 */
export function longestRun(modules) {
  const has = new Set(modules.map(([x, y]) => `${x} ${y}`));
  let best = modules.slice(0, 1);
  for (const [dx, dy] of [
    [MODULE, 0],
    [0, MODULE],
  ]) {
    for (const [x, y] of modules) {
      if (has.has(`${x - dx} ${y - dy}`)) continue;
      const run = [];
      while (has.has(`${x + run.length * dx} ${y + run.length * dy}`)) {
        run.push([x + run.length * dx, y + run.length * dy]);
      }
      if (run.length > best.length) best = run;
    }
  }
  return best;
}
