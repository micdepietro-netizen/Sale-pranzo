// Avvio della pagina.
import { analyze } from '../checks/analyze.js';
import { restore } from '../state/restore.js';
import { $ } from './dom.js';
import { ctx, env, rebuildFloor } from './context.js';
import { autoArrange, bindLayoutActions } from './actions/layout.js';
import { bindPrint } from './actions/print.js';
import { drawPlan } from './draw/plan.js';
import { passageImage } from './draw/overlay.js';
import { bindModes, bindPlanPointer, syncEditCursor } from './interact/plan-pointer.js';
import { bindTableEdit } from './interact/table-edit.js';
import { bindZoom } from './interact/zoom.js';
import { bindEvening, runSimulation, showTab } from './panels/evening.js';
import { bindEvenings, renderEvenings } from './panels/evenings.js';
import { renderMessages } from './panels/messages.js';
import { bindReservations, renderReservations } from './panels/reservations.js';
import { renderSelection } from './panels/selection.js';
import { bindSettings, fillSettings } from './panels/settings.js';
import { renderSummary } from './panels/summary.js';
import { watchStackLabels } from './stacklabels.js';
import { currentSnapshot, load, save } from './storage.js';
import { localChanged, sendPresence } from './live/connection.js';
import { live } from './live/state.js';
import { bindServer, renderServer, startServer } from './panels/server.js';

ctx.refresh = (light = false) => {
  ctx.A = analyze(ctx.S.tables, env(), light);
  if (!light) {
    ctx.overlayURL = passageImage(ctx.A);
    renderSummary();
    renderMessages();
    renderSelection();
    runSimulation();
    renderReservations();
  }
  drawPlan();
  syncEditCursor();
  save();
  if (!light) localChanged();
  const selected = ctx.S.tables[ctx.sel]?.id || '';
  if (selected !== lastSelected) {
    lastSelected = selected;
    sendPresence();
  }
};

let lastSelected = '';
live.render = () => {
  renderServer();
  renderEvenings();
};

function bindAll() {
  bindSettings();
  bindLayoutActions();
  bindPrint();
  bindModes();
  bindPlanPointer();
  bindTableEdit();
  bindZoom();
  bindReservations();
  bindEvenings();
  bindEvening();
  bindServer();
}

function start(data) {
  let saved = data && data.tables ? data : null;
  if (!saved) saved = load();
  ctx.S = restore(saved);
  rebuildFloor();
  fillSettings();
  renderEvenings();
  $('undo').disabled = true;
  $('resnote').textContent =
    'Le tue 17 prenotazioni (127 persone), tutte alle 20:30 perché gli orari non erano indicati. Modifica nomi, orari e durate quando li sai.';
  ctx.refresh();
  showTab((saved && saved.tab) || 'layout');
  if (!saved) autoArrange();
  window.claude?.hot?.snapshot?.(currentSnapshot);
  startServer();
}

watchStackLabels();
bindAll();
const hot = window.claude?.hot;
if (hot?.ready) hot.ready(start);
else start(hot?.data ?? {});
