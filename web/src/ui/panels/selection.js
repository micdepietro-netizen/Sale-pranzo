// Riquadro del tavolo selezionato.
import { esc } from '../../core/format.js';
import { shape } from '../../tables/shape.js';
import { $ } from '../dom.js';
import { ctx } from '../context.js';

export function renderSelection() {
  const { S, A, sel } = ctx;
  const box = $('selbox');
  if (sel < 0 || !S.tables[sel]) {
    box.classList.add('hide');
    return;
  }
  box.classList.remove('hide');
  const t = S.tables[sel];
  const g = A.g[sel];
  const sh = shape(t);
  $('selt').textContent = `Tavolo ${g.id} · ${g.n} posti · ${sh.n} moduli`;
  $('selsh').value = t.sh || 'I';
  $('kval').textContent = `${sh.k} · ${sh.k * 80} cm`;
  $('aval').textContent = `${sh.a} · ${sh.a * 80} cm`;
  $('armrow').classList.toggle('hide', sh.a === 0);
  $('armlab').textContent = t.sh === 'U' ? 'Bracci' : 'Braccio';
  $('mir').classList.toggle('hide', t.sh !== 'L');
  $('innrow').classList.toggle('hide', (t.sh || 'I') === 'I');
  $('lock').checked = !!t.lock;
  $('hd0').checked = !!t.h[0];
  $('hd1').checked = !!t.h[1];
  $('inn').checked = t.in !== 0;
  $('selp').innerHTML =
    '<option value="">Nessuna</option>' +
    S.res
      .map((r) => `<option value="${r.id}"${t.p === r.id ? ' selected' : ''}>${esc(r.n)} · ${r.p} p.</option>`)
      .join('');
}
