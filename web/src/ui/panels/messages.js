// Elenco dei controlli: gruppi senza posto, gruppi divisi, avvisi.
import { esc } from '../../core/format.js';
import { $ } from '../dom.js';
import { ctx, resById } from '../context.js';

const MAX_SHOWN = 16;

/** Messaggi come [ok, testo]: ok=1 per le conferme, 0 per gli avvisi. */
export function messages() {
  const { S, A } = ctx;
  const items = [];
  ctx.unplaced.forEach((id) => {
    const r = resById(id);
    if (!r) return;
    const big = +r.p >= 40 && !(S.p.merge && S.p.doors);
    const hint = big
      ? '. I tavoli di un gruppo stanno in una sola sala: per un gruppo così grande attiva «Porte tra Rettangolare e Quadrata aperte» e/o «Saletta e Rettangolare come sala unica».'
      : '';
    items.push([0, `Non c'è posto per ${r.n} (${r.p} persone)` + hint]);
  });
  ctx.autoSplit.forEach(([id, n]) => {
    const r = resById(id);
    if (r && S.tables.some((t) => t.p === id))
      items.push([1, `${r.n} (${r.p} persone) diviso in ${n} tavoli per farlo stare`]);
  });
  const assigned = new Set(S.tables.map((t) => t.p).filter((p) => p != null));
  const without = S.res.filter((r) => !assigned.has(r.id) && !ctx.unplaced.includes(r.id));
  if (assigned.size && without.length) items.push([0, `Senza tavolo assegnato: ${without.map((r) => r.n).join(', ')}`]);
  A.msgs.forEach((m) => items.push([0, m]));
  A.V.forEach((v, i) => v.forEach((m) => items.push([0, `${A.g[i].id}: ${m}`])));
  if (!items.length) {
    const p = S.p;
    items.push([
      1,
      p.party
        ? `Regole da festa rispettate: almeno ${p.frow} cm tra le file, ${p.fside} cm per passare ai lati, ${p.wallc || 0} cm dietro le sedie contro il muro, ogni tavolo raggiungibile.`
        : `Tutti i passaggi sono rispettati: corsia da ${p.main} cm dagli ingressi, ${p.seat} cm tra le sedie, ${p.wallc || 0} cm dietro le sedie contro il muro, ogni tavolo raggiungibile.`,
    ]);
  }
  return items;
}

export function renderMessages() {
  const items = messages();
  $('msgs').innerHTML =
    items
      .slice(0, MAX_SHOWN)
      .map(
        ([ok, m]) =>
          `<li><span class="ic ${ok ? 'ok' : ''}" aria-hidden="true">${ok ? '✓' : '!'}</span><span>${esc(m)}</span></li>`,
      )
      .join('') + (items.length > MAX_SHOWN ? `<li>…e altri ${items.length - MAX_SHOWN} avvisi</li>` : '');
}
