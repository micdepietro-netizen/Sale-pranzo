// The touched table as it is: shape, modules, the seats that fit, and the head
// seats as buttons. A manual table is gray, each side and its chairs in the
// side's colour.
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { MODULE, shape, sideOfZone, sidesOf } from '../../../tables/shape.js';
import { outline } from '../../plan/outline.js';

/** Pixels: the largest module and the space around the table. */
const LARGEST = 56;
const PAD = 24;
/** A manual table has wider edges between it and its chairs. */
const MANUAL_PAD = 26;
/** The tallest table drawn, also as a part of the screen, to keep the panel short. */
const TALLEST = 168;
const SHARE = 0.16;
/** Touch area of a head seat. */
const TOUCH = 44;

/** Where the chair on side d of the module at column i, row j sits, in cm. */
function chairBox(i, j, d, along, depth, gap) {
  const x = i * MODULE;
  const y = j * MODULE;
  const mid = (MODULE - along) / 2;
  const out = MODULE + gap;
  if (d === 0) return [x + mid, y - gap - depth, along, depth];
  if (d === 1) return [x + out, y + mid, depth, along];
  if (d === 2) return [x + mid, y + out, along, depth];
  return [x - gap - depth, y + mid, depth, along];
}

/** The chair of a seat zone on a side of a manual table: narrower where the seats are close. */
function sideChair(t, [x, y, w, h, side], along, depth, gap) {
  const length = Math.min(along, 0.75 * (side % 2 ? h : w));
  const middle = side % 2 ? y + h / 2 - t.y : x + w / 2 - t.x;
  // The line of the table edge the zone looks at.
  const edge = side === 0 ? y + h - t.y : side === 1 ? x - t.x : side === 2 ? y - t.y : x + w - t.x;
  const near = side === 0 || side === 3 ? edge - gap - depth : edge + gap;
  return side % 2 ? [near, middle - length / 2, depth, length] : [middle - length / 2, near, length, depth];
}

/** Module and side of a chair zone of the geometry. */
function seatKey(t, [x, y, w, h, side]) {
  const left = side === 1 ? x - MODULE : side === 3 ? x + w : x;
  const top = side === 0 ? y + h : side === 2 ? y - MODULE : y;
  return [Math.round((left - t.x) / MODULE), Math.round((top - t.y) / MODULE), side].join();
}

/**
 * The head edges, left to right or top to bottom, each with its name and the
 * center of its chair in pixels.
 */
function heads(edges, k, pad = PAD) {
  const found = edges
    .filter((e) => e.head >= 0)
    .map((e) => {
      const [x, y, w, h] = chairBox(e.i, e.j, e.d, 0, 0, 0);
      return { ...e, x: pad + (x + w / 2) * k, y: pad + (y + h / 2) * k };
    });
  // A U with two modules on the long side is a block without ends.
  if (!found.length) return found;
  const [a, b] = found;
  // As far across as down, give or take the rounding of the two scales, is
  // across: drawing and switches name the same ends.
  const across = Math.abs(a.x - b.x) >= Math.abs(a.y - b.y) - 0.01;
  const axis = across ? 'x' : 'y';
  found.sort((p, q) => p[axis] - q[axis]);
  const names = across ? ['a sinistra', 'a destra'] : ['in alto', 'in basso'];
  // On a small drawing two areas would cover each other: they move apart.
  const [p, q] = found;
  if (Math.abs(p.x - q.x) < TOUCH && Math.abs(p.y - q.y) < TOUCH) {
    const middle = (p[axis] + q[axis]) / 2;
    p[axis] = middle - TOUCH / 2;
    q[axis] = middle + TOUCH / 2;
  }
  return found.map((e, i) => ({ ...e, name: 'Capotavola ' + names[i] }));
}

/** The names of the two head seats of a table, in the order of the screen. */
export const headsOf = (t) => heads(shape(t).edges, 1).map(({ head, name }) => ({ head, name }));

/** Width of the element, kept up to date. */
function useWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const measure = () => setWidth(ref.current.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

/** tallest, share: the most the table may be high, in pixels and as a part of the screen. */
export function TableDrawing({ table: t, seats, room, free, onHead, tallest = TALLEST, share = SHARE }) {
  const [ref, width] = useWidth();
  const s = shape(t);
  const manual = !!t.manual;
  const pad = manual ? MANUAL_PAD : PAD;
  const m = Math.max(
    8,
    Math.min(LARGEST, (width - 2 * pad) / s.w, Math.min(tallest, window.innerHeight * share) / s.h),
  );
  const k = m / MODULE;
  const size = [s.w * m + 2 * pad, s.h * m + 2 * pad];
  // Chairs shrink with small modules.
  const small = Math.min(1, m / 50) / k;
  const chair = (i, j, d) => chairBox(i, j, d, 24 * small, 16 * small, 4 * small);
  const box = ([x, y, w, h]) => ({ x, y, width: w, height: h, rx: 5 * small });

  const taken = new Set(manual ? [] : seats.map((z) => seatKey(t, z)));
  const sides = s.edges.filter((e) => e.head < 0 && taken.has([e.i, e.j, e.d].join()));
  // The heads of a manual table are chosen with the number of their side.
  const ends = manual ? [] : heads(s.edges, k, pad);
  // Coloured edge of a manual table, in pixels.
  const edge = Math.max(4, Math.min(8, m * 0.14));

  const modules = s.c.map(([i, j]) => [i * MODULE, j * MODULE]);
  const set = new Set(s.c.map((c) => c.join()));
  const tick = Math.min(8, m * 0.15) / k;
  const inset = Math.min(6, m * 0.12) / k;
  let joints = '';
  for (const [i, j] of s.c) {
    const x = i * MODULE;
    const y = j * MODULE;
    if (set.has([i + 1, j].join()))
      joints += `M${x + MODULE} ${y + inset}v${tick}M${x + MODULE} ${y + MODULE - inset - tick}v${tick}`;
    if (set.has([i, j + 1].join()))
      joints += `M${x + inset} ${y + MODULE}h${tick}M${x + MODULE - inset - tick} ${y + MODULE}h${tick}`;
  }

  // The length is written on the long side, which comes first in the shape.
  const [i0, j0] = s.c[0];
  const [i1, j1] = s.c[s.k - 1];
  const x = pad + ((i0 + i1 + 1) / 2) * m;
  const y = pad + ((j0 + j1 + 1) / 2) * m;
  const upright = s.k > 1 && i0 === i1;
  const color = (side) => `var(--side-${side + 1})`;
  const measure = `${s.k * MODULE} cm`;
  const font = Math.min(14.5, Math.max(10, m * 0.8));
  // A digit or a letter is about 0.6 of the font size.
  const fits = font <= m - 2 && measure.length * font * 0.6 <= s.k * m - 4;

  return (
    <div class="art-box" ref={ref}>
      {width > 0 && (
        <div
          class={manual ? `art manual ${room}` : free ? `art free ${room}` : `art ${room}`}
          style={{ width: `${size[0]}px`, height: `${size[1]}px` }}
        >
          <svg width={size[0]} height={size[1]} aria-hidden="true">
            <g transform={`translate(${pad} ${pad}) scale(${k})`}>
              {sides.map((e) => (
                <rect key={[e.i, e.j, e.d].join()} class="chair" {...box(chair(e.i, e.j, e.d))} />
              ))}
              {ends.map((e) => {
                const on = !!t.h[e.head];
                const blocked = on && !taken.has([e.i, e.j, e.d].join()) ? ' blocked' : '';
                return (
                  <rect
                    key={e.head}
                    class={`chair head ${on ? 'on' : 'off'}${blocked}`}
                    {...box(chair(e.i, e.j, e.d))}
                  />
                );
              })}
              <path class="top" d={outline(modules, manual ? 0 : Math.min(14, m / 4) / k)} />
              <path class="joints" d={joints} />
              {manual &&
                // Square ends: the edges of two sides touch at every corner.
                sidesOf(t).map(({ from, to }, i) => (
                  <line
                    key={i}
                    class="side"
                    data-side={i}
                    x1={from[0]}
                    y1={from[1]}
                    x2={to[0]}
                    y2={to[1]}
                    style={{ stroke: color(i), strokeWidth: `${edge}px` }}
                  />
                ))}
              {manual &&
                seats.map((z) => {
                  const side = sideOfZone(t, z);
                  return (
                    <rect
                      key={z.join()}
                      class="chair"
                      data-side={side}
                      style={{ stroke: color(side) }}
                      {...box(sideChair(t, z, 24 * small, 16 * small, 4 * small + edge / 2 / k))}
                    />
                  );
                })}
            </g>
            {fits && (
              <text
                x={x}
                y={y}
                dy="0.35em"
                style={{ fontSize: `${font}px` }}
                transform={upright ? `rotate(-90 ${x} ${y})` : undefined}
              >
                {measure}
              </text>
            )}
          </svg>
          {ends.map((e) => (
            <button
              key={e.head}
              type="button"
              style={{ left: `${e.x}px`, top: `${e.y}px` }}
              aria-label={e.name}
              title={e.name}
              aria-pressed={t.h[e.head] ? 'true' : 'false'}
              aria-description={t.h[e.head] && !taken.has([e.i, e.j, e.d].join()) ? 'La sedia non ci sta' : undefined}
              onClick={() => onHead(e.head)}
            />
          ))}
        </div>
      )}
      {width > 0 && !fits && <p class="art-measure">{measure}</p>}
    </div>
  );
}
