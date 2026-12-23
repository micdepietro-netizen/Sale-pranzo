// Stampa della disposizione: pianta e tabella dei tavoli.
import { esc } from '../../core/format.js';
import { ROOMS } from '../../plan/rooms.js';
import { shape } from '../../tables/shape.js';
import { $ } from '../dom.js';
import { ctx, resById } from '../context.js';
import { PLAN_VIEWBOX } from '../draw/building.js';
import { planSvg } from '../draw/plan.js';

// Scritto a pezzi perché il codice finisce dentro un tag <script> della pagina.
const SCRIPT_END = '<' + '/script>';

const SHAPE_NAMES = { I: 'in linea', L: 'a L', U: 'a U' };

const PRINT_CSS =
  ':root{--ink:#1d1a1a;--muted:#625b5a;--line:#e6e0de;--panel:#f6f2f1;--floor:#fff;--wall:#2b2626;--hat:#d9d2cf;--acc:#e9a420;--bad:#dc3c3d;--r0:#257de0;--r1:#f47230;--r2:#00b894}body{font:14px/1.4 Inter,Arial,sans-serif;color:#000;margin:0;padding:10mm}@page{size:A4 landscape;margin:10mm}h1{font-size:20pt;margin:0 0 4mm}.pv-sum{margin:0 0 3mm}svg{width:100%;height:auto;max-height:165mm}.pv-page{break-after:page}table{border-collapse:collapse;width:100%;font-size:10pt}td,th{text-align:left;padding:3px 6px;border-bottom:1px solid #ccc}';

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

/** Stampa con l'app Android, con un file da aprire (dentro Claude) o con il browser. */
export async function printLayout() {
  const title = buildPrint();
  const android = window.AndroidApp;
  if (android && android.print) {
    android.print(title);
    return;
  }
  const downloads = window.claude?.use ? await window.claude.use('downloads').catch(() => null) : null;
  if (downloads) {
    const html = `<!DOCTYPE html><html lang="it"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${PRINT_CSS}</style></head><body>${$('printView').innerHTML}<script>addEventListener('load',()=>setTimeout(()=>print(),300))${SCRIPT_END}</body></html>`;
    try {
      await downloads.save({ filename: title.replace(/[\\/:*?"<>|]/g, '-') + '.html', data: html });
      $('busy').textContent = 'File salvato: aprilo nel browser, si apre la stampa (puoi anche salvare in PDF).';
    } catch (e) {
      $('busy').textContent =
        e && e.code === 'declined'
          ? 'Salvataggio annullato.'
          : "Qui non posso salvare il file: usa l'app Android per stampare.";
    }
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
