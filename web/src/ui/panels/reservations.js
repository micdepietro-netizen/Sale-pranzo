// Elenco delle prenotazioni sotto la pianta.
import { esc, hhmm } from '../../core/format.js';
import { ROOMS } from '../../plan/rooms.js';
import { generateReservations } from '../../reservations/generate.js';
import { reservationsFromPlan } from '../../reservations/fromplan.js';
import { formatReservations, newReservation, parseReservations, sortReservations } from '../../reservations/model.js';
import { shape } from '../../tables/shape.js';
import { $ } from '../dom.js';
import { ctx, forgetArrangement, remember } from '../context.js';
import { newReservationId } from '../live/connection.js';

const SHAPE_NAMES = { I: 'in linea', L: 'a L', U: 'a U' };
const nextId = () => newReservationId();

/** Testo della colonna «Tavolo assegnato». */
export function assignedText(r, k) {
  const { S, A, SIM } = ctx;
  const out = SIM ? SIM.out : [];
  const own = S.tables.map((t, i) => (t.p === r.id ? i : -1)).filter((i) => i >= 0);
  const first = own[0] ?? -1;
  if (own.length > 1) {
    return `${own.map((i) => A.g[i].id).join(' + ')} · ${own.length} tavoli · ${own.reduce((s, i) => s + A.g[i].n, 0)} posti`;
  }
  if (first >= 0) {
    const t = S.tables[first];
    return `${A.g[first].id} · ${SHAPE_NAMES[t.sh || 'I']} · ${shape(t).n} mod. · ${A.g[first].n} posti`;
  }
  if (ctx.unplaced.includes(r.id)) return '<span class="lost">non c\'è posto</span>';
  if (out[k] && out[k].lost) return `<span class="lost">perso: ${esc(out[k].lost)}</span>`;
  if (out[k]) return `${esc(out[k].table)} alle ${hhmm(out[k].s)}`;
  return '';
}

const options = (list, value) =>
  list.map(([v, l]) => `<option value="${v}"${value === v ? ' selected' : ''}>${l}</option>`).join('');

function row(r, k) {
  const rooms = [['', 'Qualsiasi'], ...ROOMS.map((R) => [R.k, R.name])];
  const shapes = [
    ['A', 'Automatica'],
    ['I', 'In linea'],
    ['L', 'A L'],
    ['U', 'A U'],
  ];
  const heads = [
    ['', 'Come impostato'],
    ['si', 'Sì'],
    ['no', 'No'],
  ];
  return (
    `<tr><td><input id="rn${k}" value="${esc(r.n)}" aria-label="Nome"></td>` +
    `<td><input id="rt${k}" type="time" value="${esc(r.t)}" aria-label="Ora"></td>` +
    `<td><input id="rp${k}" type="number" min="1" max="60" value="${esc(r.p)}" aria-label="Persone"></td>` +
    `<td><input id="rd${k}" type="number" min="15" max="300" step="5" value="${esc(r.d)}" aria-label="Durata"></td>` +
    `<td><select id="rr${k}" aria-label="Sala">${options(rooms, r.r)}</select></td>` +
    `<td><select id="rs${k}" aria-label="Forma del tavolo">${options(shapes, r.sh || 'A')}</select></td>` +
    `<td><select id="rc${k}" aria-label="Capotavola">${options(heads, r.cap || '')}</select></td>` +
    `<td><input id="rv${k}" type="number" min="1" max="6" value="${esc(r.tv || 1)}" aria-label="Numero di tavoli"></td>` +
    `<td class="o">${assignedText(r, k)}</td>` +
    `<td><button type="button" class="b" data-del="${k}" aria-label="Elimina prenotazione">✕</button></td></tr>`
  );
}

export function renderReservations() {
  const body = $('resTable').tBodies[0];
  const focused = document.activeElement && document.activeElement.id;
  body.innerHTML = ctx.S.res.map(row).join('');
  if (focused && $(focused)) $(focused).focus();
}

const FIELDS = { s: 'sh', c: 'cap', v: 'tv' };

export function bindReservations() {
  $('resTable').addEventListener('change', (e) => {
    const m = e.target.id.match(/^r([ntpdrscv])(\d+)$/);
    if (!m) return;
    const r = ctx.S.res[+m[2]];
    r[FIELDS[m[1]] || m[1]] = 'pdv'.includes(m[1]) ? +e.target.value : e.target.value;
    ctx.refresh();
  });
  $('resTable').addEventListener('click', (e) => {
    const b = e.target.closest('[data-del]');
    if (!b) return;
    const r = ctx.S.res.splice(+b.dataset.del, 1)[0];
    ctx.S.tables.forEach((t) => t.p === r.id && (t.p = null));
    ctx.refresh();
  });
  $('resSort').onchange = (e) => {
    const roomIdx = (r) => {
      const i = ctx.S.tables.findIndex((t) => t.p === r.id);
      return i >= 0 && ctx.A ? ctx.A.g[i].r : r.r ? 'SRQ'.indexOf(r.r) + 0.5 : 9;
    };
    if (e.target.value) sortReservations(ctx.S.res, e.target.value, roomIdx);
    ctx.refresh();
  };
  $('addRes').onclick = () => {
    ctx.S.res.unshift(newReservation(nextId()));
    ctx.refresh();
    const f = $('rn0');
    if (f) {
      f.focus();
      f.select();
      f.scrollIntoView({ block: 'center' });
    }
  };
  $('copyR').onclick = async () => {
    const txt = formatReservations(ctx.S.res);
    $('rtext').value = txt;
    $('rtext').closest('details').open = true;
    try {
      await navigator.clipboard.writeText(txt);
      $('copyR').textContent = 'Copiato';
    } catch {
      // Appunti non disponibili: il testo resta nel riquadro.
    }
  };
  $('pasteR').onclick = () => {
    const { list } = parseReservations($('rtext').value, nextId);
    if (!list.length) return;
    ctx.S.res = list;
    ctx.S.tables.forEach((t) => (t.p = null));
    forgetArrangement();
    $('resnote').textContent =
      'Prenotazioni caricate dal testo. Premi «Disponi per le prenotazioni» per assegnare i tavoli.';
    ctx.refresh();
  };
  $('fromPlan').onclick = () => {
    if (!ctx.S.tables.length) return;
    remember();
    ctx.S.res = reservationsFromPlan(ctx.S.tables, ctx.A.g, ctx.S.res, nextId);
    forgetArrangement();
    $('resnote').textContent =
      'Elenco ricavato dai tavoli in pianta: le persone sono i posti di ogni tavolo. Correggile, poi premi «Disponi automaticamente».';
    ctx.refresh();
  };
  $('gen').onclick = () => {
    const S = ctx.S;
    S.gen = {
      n: Math.max(1, +$('g-n').value || 1),
      mode: $('g-mode').value,
      m: [0, 1, 2, 3].map((k) => Math.max(0, +$('g-m' + k).value || 0)),
      seed: +$('g-seed').value || 1,
    };
    S.res = generateReservations(S.gen, nextId);
    S.tables.forEach((t) => (t.p = null));
    forgetArrangement();
    $('resnote').textContent =
      'Prenotazioni di esempio generate casualmente. Premi «Disponi per le prenotazioni» per assegnare i tavoli, oppure guarda la serata nel tempo.';
    ctx.refresh();
  };
}
