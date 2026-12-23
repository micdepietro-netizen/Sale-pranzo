// Serate salvate: sul server quando collegati, altrimenti su questo dispositivo.
import { esc, shortDateTime } from '../../core/format.js';
import { deleteEvening, eveningNames, loadEvening, saveEvening } from '../../state/evenings.js';
import { $ } from '../dom.js';
import { ctx, rebuildFloor, remember } from '../context.js';
import { deleteEvening as deleteShared, openEvening, saveEvening as saveShared } from '../live/connection.js';
import { live } from '../live/state.js';
import { save } from '../storage.js';

const shared = () => !!live.api;

/** Serate da elencare. */
function evenings() {
  if (shared()) return live.list.map((x) => ({ name: x.name, savedAt: x.savedAt, by: x.by }));
  return eveningNames(ctx.S).map((name) => ({ name, savedAt: ctx.S.scen[name].savedAt }));
}

export function renderEvenings() {
  const current = $('scList').value;
  const list = evenings();
  $('scList').innerHTML =
    list
      .map((x) => {
        const when = x.savedAt ? ' · salvata il ' + shortDateTime(x.savedAt) : '';
        const who = x.by ? ' da ' + esc(x.by) : '';
        return `<option value="${esc(x.name)}">${esc(x.name)}${when}${who}</option>`;
      })
      .join('') || '<option value="">Nessuna</option>';
  if (current && list.some((x) => x.name === current)) $('scList').value = current;
  $('syncSt').textContent = shared()
    ? 'Sono le serate del server: le vedono tutti i dispositivi collegati.'
    : 'Restano salvate su questo dispositivo.';
}

/** Esegue un'azione sul server mostrando l'eventuale errore. */
async function onServer(work) {
  try {
    await work();
  } catch (e) {
    $('syncSt').textContent = e.message;
  }
}

function saved() {
  $('scSave').textContent = 'Salvata';
  setTimeout(() => ($('scSave').textContent = 'Salva pianta ed elenco'), 1500);
}

async function saveClick() {
  const name = $('scName').value.trim();
  if (!name) return;
  if (shared()) {
    const other = live.list.some((x) => x.name === name) && live.session.name !== name;
    if (other && !confirm(`Esiste già la serata «${name}» sul server. Sostituirla per tutti con questa pianta?`))
      return;
    await onServer(async () => {
      await saveShared(name);
      renderEvenings();
      $('scList').value = name;
      saved();
    });
    return;
  }
  saveEvening(ctx.S, name);
  renderEvenings();
  $('scList').value = name;
  save();
  saved();
}

async function loadClick() {
  const name = $('scList').value;
  if (shared()) {
    if (!name) return;
    await onServer(async () => {
      remember();
      ctx.unplaced = [];
      await openEvening(name);
      $('scName').value = name;
    });
    return;
  }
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
}

async function deleteClick() {
  const name = $('scList').value;
  if (shared()) {
    if (!name || !confirm(`Eliminare la serata «${name}» per tutti i dispositivi?`)) return;
    await onServer(() => deleteShared(name));
    return;
  }
  if (!deleteEvening(ctx.S, name)) return;
  renderEvenings();
  save();
}

export function bindEvenings() {
  $('scSave').onclick = saveClick;
  $('scLoad').onclick = loadClick;
  $('scDel').onclick = deleteClick;
}
