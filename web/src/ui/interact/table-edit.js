// Modifiche al tavolo selezionato: forma, moduli, rotazione, capotavola.
import { heightOf, widthOf } from '../../tables/shape.js';
import { $, snap5 } from '../dom.js';
import { ctx, remember } from '../context.js';

const selected = () => ctx.S.tables[ctx.sel];

/** Applica fn al tavolo selezionato tenendolo centrato dov'era. */
export function modify(fn) {
  const t = selected();
  if (!t) return;
  remember();
  const cx = t.x + widthOf(t) / 2;
  const cy = t.y + heightOf(t) / 2;
  fn(t);
  t.k = Math.max(t.sh === 'U' ? 2 : 1, t.k);
  if (t.sh !== 'I') t.a = Math.max(1, t.a || 1);
  t.x = snap5(cx - widthOf(t) / 2);
  t.y = snap5(cy - heightOf(t) / 2);
  ctx.refresh();
}

export const rotate = () => modify((t) => (t.rot = ((t.rot || 0) + 1) % 4));

export function deleteSelected() {
  if (ctx.sel < 0) return;
  remember();
  ctx.S.tables.splice(ctx.sel, 1);
  ctx.sel = -1;
  ctx.refresh();
}

/** Cambia un campo del tavolo selezionato, ricordandolo per «Annulla» se serve. */
function change(fn, undoable = true) {
  const t = selected();
  if (!t) return;
  if (undoable) remember();
  fn(t);
  ctx.refresh();
}

export function bindTableEdit() {
  $('del').onclick = deleteSelected;
  $('rot').onclick = rotate;
  $('mir').onclick = () => modify((t) => (t.mir = t.mir ? 0 : 1));
  $('kplus').onclick = () => modify((t) => (t.k = Math.min(14, t.k + 1)));
  $('kminus').onclick = () => modify((t) => (t.k = Math.max(1, t.k - 1)));
  $('aplus').onclick = () => modify((t) => (t.a = Math.min(10, (t.a || 1) + 1)));
  $('aminus').onclick = () => modify((t) => (t.a = Math.max(1, (t.a || 1) - 1)));
  $('selsh').onchange = (e) =>
    modify((t) => {
      t.sh = e.target.value;
      if (t.sh === 'I') t.a = 0;
      else {
        t.a = t.a || 2;
        if (t.sh === 'U') t.k = Math.max(3, t.k);
      }
    });
  [0, 1].forEach((k) => ($('hd' + k).onchange = (e) => change((t) => (t.h[k] = e.target.checked ? 1 : 0))));
  $('inn').onchange = (e) => change((t) => (t.in = e.target.checked ? 1 : 0));
  $('lock').onchange = (e) => change((t) => (t.lock = e.target.checked ? 1 : 0), false);
  $('selp').onchange = (e) =>
    change((t) => {
      const v = e.target.value ? +e.target.value : null;
      t.p = v;
      delete t.pp;
      ctx.unplaced = ctx.unplaced.filter((id) => id !== v);
    });
}
