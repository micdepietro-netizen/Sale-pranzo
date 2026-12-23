// Serate salvate.
import { esc, shortDateTime } from '../../core/format.js';
import { deleteEvening, eveningNames, loadEvening, saveEvening } from '../../state/evenings.js';
import { $ } from '../dom.js';
import { ctx, rebuildFloor, remember } from '../context.js';
import { save } from '../storage.js';

export function renderEvenings() {
  const S = ctx.S;
  const current = $('scList').value;
  $('scList').innerHTML =
    eveningNames(S)
      .map(
        (k) =>
          `<option value="${esc(k)}">${esc(k)}${S.scen[k].savedAt ? ' · salvata il ' + shortDateTime(S.scen[k].savedAt) : ''}</option>`,
      )
      .join('') || '<option value="">Nessuna</option>';
  if (current && S.scen[current]) $('scList').value = current;
}

export function bindEvenings() {
  $('scSave').onclick = () => {
    const name = $('scName').value.trim();
    if (!name) return;
    saveEvening(ctx.S, name);
    renderEvenings();
    $('scList').value = name;
    save();
    $('scSave').textContent = 'Salvata';
    setTimeout(() => ($('scSave').textContent = 'Salva pianta ed elenco'), 1500);
  };
  $('scLoad').onclick = () => {
    const name = $('scList').value;
    if (!ctx.S.scen[name]) return;
    remember();
    loadEvening(ctx.S, name);
    $('p-doors').checked = ctx.S.p.doors;
    $('p-party').checked = ctx.S.p.party;
    $('p-merge').checked = ctx.S.p.merge;
    $('scName').value = name;
    rebuildFloor();
    ctx.sel = -1;
    ctx.unplaced = [];
    ctx.refresh();
  };
  $('scDel').onclick = () => {
    if (!deleteEvening(ctx.S, $('scList').value)) return;
    renderEvenings();
    save();
  };
}
