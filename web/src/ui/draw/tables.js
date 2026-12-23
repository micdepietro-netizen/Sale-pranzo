// Tavoli, sedie, nomi, zone libere e distanze sulla pianta.
import { esc } from '../../core/format.js';
import { nearest, rdist } from '../../core/geometry.js';
import { ROOMS } from '../../plan/rooms.js';
import { seatGap } from '../../plan/rules.js';
import { shape } from '../../tables/shape.js';
import { rectAttrs as rc } from '../dom.js';

/** Sedia disegnata dentro la sua zona, rivolta verso il tavolo. */
export function chairSvg(z) {
  const s = z[4];
  const r =
    s === 0
      ? [z[0] + 20, z[1] + z[3] - 36, 40, 28]
      : s === 2
        ? [z[0] + 20, z[1] + 8, 40, 28]
        : s === 3
          ? [z[0] + z[2] - 36, z[1] + 20, 28, 40]
          : [z[0] + 8, z[1] + 20, 28, 40];
  return `<rect ${rc(r)} rx="7" style="fill:var(--panel);stroke:var(--wall)" stroke-width="3"/>`;
}

/** Centro del lato lungo, e rotazione del testo se è verticale. */
export function labelPosition(t) {
  const s = shape(t);
  const c0 = s.c[0];
  const c1 = s.c[s.k - 1];
  const cx = t.x + 40 + 40 * (c0[0] + c1[0]);
  const cy = t.y + 40 + 40 * (c0[1] + c1[1]);
  const vertical = c0[0] === c1[0] && s.k > 1;
  return { cx, cy, rot: vertical ? ` transform="rotate(-90 ${cx} ${cy})"` : '', big: s.k > 1 };
}

/** Nome e posti del tavolo, con la prenotazione se c'è. */
export function tableLabel(t, g, tables, resById, color) {
  const rs = t.p != null && resById(t.p);
  const { cx, cy, rot, big } = labelPosition(t);
  const same = rs ? tables.filter((u) => u.p === t.p) : [];
  const ix = same.indexOf(t);
  const seats = rs
    ? same.length > 1
      ? ` · ${t.pp ? t.pp + '/' : ''}${g.n} posti`
      : ` · ${rs.p}/${g.n}`
    : ` · ${g.n} posti`;
  const l1 = g.id + seats + (t.lock ? ' · fisso' : '');
  const l2 = rs ? rs.n + (same.length > 1 ? ` ${ix + 1}/${same.length}` : '') : '';
  const fs = big ? 26 : 22;
  const second = l2 && big ? `<tspan x="${cx}" dy="${fs + 2}" font-weight="400">${esc(l2)}</tspan>` : '';
  return `<text x="${cx}" y="${cy + (l2 && big ? -4 : 8)}" text-anchor="middle" font-size="${fs}" font-weight="600" style="fill:${color || 'var(--ink)'};pointer-events:none"${rot}>${esc(big ? l1 : g.id)}${second}</text>`;
}

/** Zone libere, più quella che si sta disegnando. */
export function zonesSvg(zones, drawing) {
  return (
    (zones || [])
      .map(
        (z, i) =>
          `<g data-z="${i}"><rect ${rc(z)} style="fill:color-mix(in srgb,var(--muted) 14%,transparent);stroke:var(--muted)" stroke-width="4" stroke-dasharray="16 10"/><text x="${z[0] + z[2] / 2}" y="${z[1] + z[3] / 2 + 10}" text-anchor="middle" font-size="30" style="fill:var(--muted);pointer-events:none">zona libera</text></g>`,
      )
      .join('') +
    (drawing
      ? `<rect ${rc(drawing)} style="fill:color-mix(in srgb,var(--acc) 25%,transparent);stroke:var(--acc)" stroke-width="4"/>`
      : '')
  );
}

/**
 * Quote tra tavoli vicini della stessa sala (rosse se sotto il minimo) e
 * dai tavoli ai muri quando sono a meno di 130 cm.
 */
export function distancesSvg(g, p) {
  const gap = seatGap(p);
  const lines = [];
  for (let i = 0; i < g.length; i++) {
    for (let j = i + 1; j < g.length; j++) {
      if (g[i].grp === g[j].grp || g[i].r !== g[j].r) continue;
      if (rdist(g[i].bb, g[j].bb) >= 180) continue;
      let best = null;
      for (const a of g[i].fp)
        for (const b of g[j].fp) {
          const q = nearest(a, b);
          if (!best || q[4] < best[4]) best = q;
        }
      if (best && best[4] > 0) lines.push([...best, gap]);
    }
  }
  g.forEach((x) => {
    if (x.r < 0) return;
    const R = ROOMS[x.r];
    const b = x.bb;
    const midY = b[1] + b[3] / 2;
    const midX = b[0] + b[2] / 2;
    [
      [b[0] - R.x, [R.x, midY, b[0], midY]],
      [R.x + R.w - b[0] - b[2], [b[0] + b[2], midY, R.x + R.w, midY]],
      [b[1] - R.y, [midX, R.y, midX, b[1]]],
      [R.y + R.h - b[1] - b[3], [midX, b[1] + b[3], midX, R.y + R.h]],
    ].forEach(([d, c]) => {
      if (d >= 5 && d < 130) lines.push([...c, d, 0]);
    });
  });
  let s = '';
  for (const [x1, y1, x2, y2, d, need] of lines) {
    const bad = need && d < need - 0.5;
    const col = bad ? 'var(--bad)' : 'var(--ink)';
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    s += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" style="stroke:${col}" stroke-width="3" stroke-dasharray="${need ? '' : '8 6'}"/><text x="${mx}" y="${my + 9}" text-anchor="middle" font-size="26" font-weight="700" style="fill:${col};stroke:var(--floor);stroke-width:7;paint-order:stroke;pointer-events:none">${Math.round(d)}</text>`;
  }
  return s;
}
