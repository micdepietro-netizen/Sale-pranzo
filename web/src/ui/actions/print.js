// Stampa della disposizione: pianta e tabella dei tavoli.
import { esc } from '../../core/format.js';
import { ROOMS } from '../../plan/rooms.js';
import { shape } from '../../tables/shape.js';
import { $ } from '../dom.js';
import { ctx, resById } from '../context.js';
import { PLAN_VIEWBOX } from '../draw/building.js';
import { planSvg } from '../draw/plan.js';

const SHAPE_NAMES = { I: 'in linea', L: 'a L', U: 'a U' };

const today = () => {
  const d = new Date();
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
};

/** Prepara la pagina di stampa e ne restituisce il titolo. */
export function buildPrint() {
  const { S, A } = ctx;
  const svg = `<svg class="plan" id="planPrint" aria-label="Pianta delle tre sale con i tavoli" viewBox="${PLAN_VIEWBOX}">${planSvg({ selected: -1, showAisle: false, hatch: 'pr' })}</svg>`;
  const g = A.g;
  const seats = g.reduce((a, x) => a + x.n, 0);
  const booked = S.res.reduce((a, r) => a + (+r.p || 0), 0);
  const order = S.tables.map((_, i) => i).sort((a, b) => g[a].r - g[b].r || +g[a].id.slice(1) - +g[b].id.slice(1));
  const name = $('scName').value.trim();
  const rooms = ROOMS.map((R, k) => {
    const ts = g.filter((x) => x.r === k);
    return `${R.name}: ${ts.length} tavoli, ${ts.reduce((a, x) => a + x.n, 0)} posti`;
  }).join(' · ');
  const head = `<h1>Disposizione${name ? ' ' + esc(name) : ''}</h1><p class="pv-sum">${S.tables.length} tavoli · ${seats} posti · ${booked} persone prenotate · ${rooms} · stampata il ${today()}</p>`;
  const rows = order
    .map((i) => {
      const t = S.tables[i];
      const r = t.p != null && resById(t.p);
      const n = shape(t).n;
      return `<tr><td>${g[i].id}</td><td>${g[i].r >= 0 ? ROOMS[g[i].r].name : ''}</td><td>${SHAPE_NAMES[t.sh || 'I']} · ${n} modul${n > 1 ? 'i' : 'o'}</td><td>${g[i].n}</td><td>${r ? esc(r.n) : ''}</td><td>${r ? r.p : ''}</td><td>${r ? esc(r.t) : ''}</td><td>${A.V[i].length ? esc(A.V[i][0]) : ''}</td></tr>`;
    })
    .join('');
  $('printView').innerHTML =
    `<div class="pv-page">${head}${svg}</div><div>${head}<table><thead><tr><th>Tavolo</th><th>Sala</th><th>Forma</th><th>Posti</th><th>Prenotazione</th><th>Persone</th><th>Ora</th><th>Avviso</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  return 'Disposizione' + (name ? ' ' + name : '');
}

/** Stampa con l'app Android o con il browser. */
export function printLayout() {
  const title = buildPrint();
  const android = window.AndroidApp;
  if (android && android.print) {
    android.print(title);
    return;
  }
  try {
    window.print();
  } catch {
    // Stampa non disponibile: lo dice il messaggio qui sotto.
  }
  $('busy').textContent = "Se non si apre la finestra di stampa, usa l'app Android per stampare.";
}

export function bindPrint() {
  $('print').onclick = printLayout;
}
