// La pianta modificabile.
import { $, rectAttrs as rc } from '../dom.js';
import { ctx, resById } from '../context.js';
import { PLAN_VIEWBOX, buildingSvg } from './building.js';
import { chairSvg, distancesSvg, tableLabel, zonesSvg } from './tables.js';

/** Zona libera che si sta disegnando, impostata dall'interazione. */
export const drawing = { zone: null };

/** SVG della pianta. Senza selezione e passaggi serve anche per la stampa. */
export function planSvg({ selected = ctx.sel, showAisle = $('showAisle').checked, hatch = 'h1' } = {}) {
  const { S, A } = ctx;
  let s = buildingSvg(hatch, S.p.doors);
  if (showAisle && ctx.overlayURL) {
    s += `<image href="${ctx.overlayURL}" x="0" y="0" width="2400" height="1600" preserveAspectRatio="none" style="image-rendering:pixelated"/>`;
  }
  s += zonesSvg(S.zones, drawing.zone);
  S.tables.forEach((t, i) => {
    const g = A.g[i];
    const bad = A.V[i].length > 0;
    if (i === selected) {
      g.ch.forEach(
        (z) =>
          (s += `<rect ${rc(z)} fill="none" style="stroke:var(--muted)" stroke-dasharray="6 6" stroke-width="2"/>`),
      );
    }
    g.ch.forEach((z) => (s += chairSvg(z)));
    const fill = bad
      ? 'color-mix(in srgb,var(--bad) 22%,var(--floor))'
      : t.p != null
        ? `color-mix(in srgb,var(--r${Math.max(0, g.r)}) 22%,var(--floor))`
        : 'var(--floor)';
    const stroke = bad ? 'var(--bad)' : i === selected ? 'var(--acc)' : 'var(--wall)';
    const width = bad || i === selected ? 6 : 3;
    s +=
      `<g data-i="${i}" style="cursor:grab">` +
      g.m.map((m) => `<rect ${rc(m)} style="fill:${fill};stroke:${stroke}" stroke-width="${width}"/>`).join('');
    s += tableLabel(t, g, S.tables, resById) + '</g>';
  });
  if (S.p.dims !== false) s += distancesSvg(A.g, S.p);
  return s;
}

export function drawPlan() {
  const svg = $('plan');
  svg.setAttribute('viewBox', PLAN_VIEWBOX);
  svg.innerHTML = planSvg();
}
