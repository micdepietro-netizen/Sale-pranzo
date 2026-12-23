// Pulsanti della disposizione: automatica, capienza, festa, annulla, svuota, copia e incolla.
import { fillRooms } from '../../layout/fill.js';
import { packParties } from '../../layout/pack.js';
import { partyRows } from '../../layout/rows.js';
import { QUADRATA } from '../../plan/rooms.js';
import { layoutFromText, layoutToText } from '../../state/layouttext.js';
import { $, pause } from '../dom.js';
import { ctx, env, remember, roomOf } from '../context.js';

/** Esegue un calcolo lungo con il pulsante disattivato e il messaggio di attesa. */
async function busy(buttonId, work) {
  const status = $('busy');
  status.textContent = 'Calcolo in corso…';
  $(buttonId).disabled = true;
  await pause();
  const progress = (f) => (status.textContent = `Calcolo in corso… ${Math.round(100 * f)}%`);
  try {
    await work(progress);
  } finally {
    status.textContent = '';
    $(buttonId).disabled = false;
  }
}

export function autoArrange() {
  return busy('pack', async (progress) => {
    const best = await packParties(ctx.S.res, ctx.S.tables, env(), { pause, progress });
    remember();
    ctx.S.tables = best.tables;
    ctx.unplaced = best.missing;
    ctx.autoSplit = best.split;
    ctx.sel = -1;
  }).then(() => ctx.refresh());
}

export function fillCapacity() {
  ctx.S.p.party = false;
  $('p-party').checked = false;
  return busy('fill', async () => {
    const best = await fillRooms(env(), { pause });
    remember();
    ctx.S.tables = best;
    ctx.unplaced = [];
    ctx.sel = -1;
  }).then(() => ctx.refresh());
}

export function partyInQuadrata() {
  remember();
  ctx.S.p.party = true;
  $('p-party').checked = true;
  ctx.S.tables = ctx.S.tables.filter((t) => roomOf(t) !== QUADRATA).concat(partyRows(ctx.S.p));
  ctx.unplaced = [];
  ctx.sel = -1;
  ctx.refresh();
}

export function bindLayoutActions() {
  $('pack').onclick = autoArrange;
  $('fill').onclick = fillCapacity;
  $('festa').onclick = partyInQuadrata;
  $('undo').onclick = () => {
    const tables = ctx.history.pop();
    if (!tables) return;
    ctx.S.tables = tables;
    ctx.sel = -1;
    $('undo').disabled = ctx.history.empty;
    ctx.refresh();
  };
  $('clear').onclick = () => {
    remember();
    ctx.S.tables = [];
    ctx.unplaced = [];
    ctx.sel = -1;
    ctx.refresh();
  };
  $('copyL').onclick = async () => {
    const txt = layoutToText(ctx.S.tables);
    $('ltext').value = txt;
    try {
      await navigator.clipboard.writeText(txt);
      $('copyL').textContent = 'Copiato';
    } catch {
      $('copyL').textContent = 'Testo qui sotto';
    }
  };
  $('pasteL').onclick = () => {
    let tables;
    try {
      tables = layoutFromText($('ltext').value);
    } catch {
      $('ltext').value = 'Testo non valido: incolla quello ottenuto con «Copia».';
      return;
    }
    remember();
    ctx.S.tables = tables;
    ctx.sel = -1;
    ctx.unplaced = [];
    ctx.refresh();
  };
}
