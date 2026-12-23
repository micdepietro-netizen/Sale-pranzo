// Numeri in testa alla pagina e riquadri delle sale.
import { decimal } from '../../core/format.js';
import { ROOMS } from '../../plan/rooms.js';
import { shape } from '../../tables/shape.js';
import { $ } from '../dom.js';
import { ctx } from '../context.js';

/** Tavoli e posti di ogni sala. */
export function perRoom(g) {
  return ROOMS.map((_, k) => {
    const ts = g.filter((x) => x.r === k);
    return { n: ts.length, c: ts.reduce((s, x) => s + x.n, 0) };
  });
}

export function renderSummary() {
  const { S, A } = ctx;
  const g = A.g;
  const seats = g.reduce((s, x) => s + x.n, 0);
  const modules = S.tables.reduce((s, t) => s + shape(t).n, 0);
  const booked = S.res.reduce((s, r) => s + (+r.p || 0), 0);
  const per = perRoom(g);
  $('kpis').innerHTML =
    `<div class="kpi"><b>${S.tables.length}</b><span>tavoli · ${modules} moduli 80 × 80</span></div><div class="kpi"><b>${seats}</b><span>coperti in pianta</span></div><div class="kpi"><b>${booked}</b><span>persone prenotate</span></div>` +
    per
      .map(
        (p, k) =>
          `<div class="kpi"><b>${p.c}</b><span><i style="background:var(--r${k})"></i>${ROOMS[k].name} · ${p.n} tavoli</span></div>`,
      )
      .join('');
  $('rooms').innerHTML = ROOMS.map((R, k) => {
    const size = `${decimal(R.w / 100, 2)} × ${decimal(R.h / 100, 2)} m misurati · ${R.mq} m²`;
    const each = per[k].c ? ` · ${decimal((R.w * R.h) / 1e4 / per[k].c, 1)} m² a coperto` : '';
    return `<div class="rm" style="border-color:var(--r${k})"><b>${R.name}</b><div>${size}</div><div>${per[k].n} tavoli · ${per[k].c} coperti${each}</div></div>`;
  }).join('');
}
