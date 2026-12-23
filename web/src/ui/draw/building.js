// Le parti fisse della pianta: muri, pavimento, pilastri, porte, ingressi,
// zona di produzione, scala e nomi delle sale.
import { ENTRANCES, OBSTACLES, OPENINGS, ROOMS, RQ_DOORS } from '../../plan/rooms.js';
import { rectAttrs as rc } from '../dom.js';

/** SVG dell'edificio. id distingue il motivo a righe quando ci sono più piante nella pagina. */
export function buildingSvg(id, doorsOpen) {
  const hat = 'hat' + id;
  let s = `<defs><pattern id="${hat}" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="14" height="14" style="fill:var(--hat)"/><line x1="0" y1="0" x2="0" y2="14" style="stroke:var(--wall)" stroke-width="3"/></pattern></defs>`;
  ROOMS.forEach(
    (R) =>
      (s += `<rect ${rc([R.x - 25, R.y - 25, R.w + 50, R.h + 50])} fill="url(#${hat})" style="stroke:var(--wall)" stroke-width="3"/>`),
  );
  ROOMS.forEach((R) => (s += `<rect ${rc([R.x, R.y, R.w, R.h])} style="fill:var(--floor)"/>`));
  OPENINGS.concat(ENTRANCES.map((d) => d.gap)).forEach((r) => (s += `<rect ${rc(r)} style="fill:var(--floor)"/>`));
  OBSTACLES.forEach((r) => (s += `<rect ${rc(r)} fill="url(#${hat})" style="stroke:var(--wall)" stroke-width="3"/>`));
  RQ_DOORS.forEach(
    (r) =>
      (s += doorsOpen
        ? `<path d="M${r[0]} ${r[1] + 12} q${r[2] / 2} 60 ${r[2]} 0" fill="none" style="stroke:var(--muted)" stroke-width="4" stroke-dasharray="10 8"/>`
        : `<rect ${rc(r)} style="fill:var(--wall)"/><text x="${r[0] + r[2] / 2}" y="${r[1] - 14}" text-anchor="middle" font-size="28" style="fill:var(--muted)">porta chiusa</text>`),
  );
  ENTRANCES.forEach((D) => {
    s += `<text x="${D.lab[0]}" y="${D.lab[1]}" text-anchor="${D.lab[2]}" font-size="32" style="fill:var(--muted)"><tspan x="${D.lab[0]}">ingresso</tspan><tspan x="${D.lab[0]}" dy="36">${D.name}</tspan></text><path d="${D.arrow}" fill="none" style="stroke:var(--muted)" stroke-width="5"/>`;
  });
  s += `<rect x="75" y="545" width="892" height="390" rx="14" fill="none" style="stroke:var(--line)" stroke-width="4" stroke-dasharray="14 10"/><text x="520" y="745" text-anchor="middle" font-size="34" style="fill:var(--muted)">pizzeria e bar (produzione)</text>`;
  s += `<g transform="translate(150 1430)" style="fill:var(--muted)"><rect width="500" height="10" style="fill:var(--wall)"/>${[0, 1, 2, 3, 4, 5].map((i) => `<rect x="${i * 100 - 2}" y="-14" width="4" height="24" style="fill:var(--wall)"/>`).join('')}<text y="-30" font-size="34">0</text><text x="500" y="-30" font-size="34" text-anchor="middle">5 m</text><text y="60" font-size="30">Misure rilevate in sala</text></g>`;
  s += ROOMS.map(
    (R, k) =>
      `<text x="${R.lab[0]}" y="${R.lab[1]}" text-anchor="${R.lab[2]}" font-size="42" font-weight="700" style="fill:var(--r${k});font-family:'Josefin Sans',sans-serif">${R.name} · ${R.mq} m²</text>`,
  ).join('');
  return s;
}

/** Inquadratura comune delle piante. */
export const PLAN_VIEWBOX = '40 -20 2345 1630';
