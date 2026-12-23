// The distances of the printed plan, in centimeters: between neighboring tables
// of a room (red under the minimum) and, dashed, to the walls under 130 cm.
import { nearest, rdist } from '../../core/geometry.js';
import { ROOMS } from '../../plan/rooms.js';
import { seatGap } from '../../plan/rules.js';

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
    for (const at of walls) if (at[4] >= 5 && at[4] < 130) lines.push({ at, wall: true });
  }
  return lines;
}

export function PrintDistances({ geometry, settings }) {
  return (
    <g class="distances">
      {distances(geometry, seatGap(settings)).map(({ at: [x1, y1, x2, y2, d], wall, short }, i) => (
        <g key={i} class={wall ? 'wall' : short ? 'short' : undefined}>
          <line x1={x1} y1={y1} x2={x2} y2={y2} />
          <text x={(x1 + x2) / 2} y={(y1 + y2) / 2} dy="0.35em">
            {Math.round(d)}
          </text>
        </g>
      ))}
    </g>
  );
}
