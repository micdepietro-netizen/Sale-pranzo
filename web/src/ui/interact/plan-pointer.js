// Tocchi, trascinamenti e tasti sulla pianta.
import { newTable } from '../../tables/shape.js';
import { $, snap5 } from '../dom.js';
import { ctx, remember, roomOf } from '../context.js';
import { drawPlan, drawing } from '../draw/plan.js';
import { renderSelection } from '../panels/selection.js';
import { deleteSelected, rotate } from './table-edit.js';

const svgPoint = (svg, e) => {
  const p = svg.createSVGPoint();
  p.x = e.clientX;
  p.y = e.clientY;
  return p.matrixTransform(svg.getScreenCTM().inverse());
};

/** La pianta mostra il cursore di modifica quando si sta selezionando o aggiungendo. */
export const syncEditCursor = () => $('plan').classList.toggle('edit', ctx.sel >= 0 || ctx.addMode || ctx.zoneMode);

let drag = null;
let zoneStart = null;

const select = (i) => {
  ctx.sel = i;
  ctx.refresh(true);
  renderSelection();
};

function down(e) {
  const svg = $('plan');
  const p = svgPoint(svg, e);
  const tableEl = e.target.closest('g[data-i]');
  if (ctx.zoneMode) {
    const zoneEl = e.target.closest('g[data-z]');
    if (zoneEl && !tableEl) {
      ctx.S.zones.splice(+zoneEl.dataset.z, 1);
      ctx.refresh();
      return;
    }
    const x = snap5(p.x);
    const y = snap5(p.y);
    zoneStart = [x, y];
    drawing.zone = [x, y, 0, 0];
    svg.setPointerCapture(e.pointerId);
    return;
  }
  // Sul telefono il primo tocco seleziona soltanto, così la pagina resta scorrevole.
  if (tableEl && e.pointerType !== 'mouse' && ctx.sel !== +tableEl.dataset.i) {
    select(+tableEl.dataset.i);
    return;
  }
  if (tableEl) {
    const i = +tableEl.dataset.i;
    const t = ctx.S.tables[i];
    ctx.sel = i;
    drag = { i, dx: p.x - t.x, dy: p.y - t.y, orig: JSON.stringify(ctx.S.tables), moved: false };
    svg.setPointerCapture(e.pointerId);
    ctx.refresh(true);
    renderSelection();
    return;
  }
  if (ctx.addMode) {
    const t = { ...newTable(), x: snap5(p.x - 40), y: snap5(p.y - 40) };
    if (roomOf(t) < 0) return;
    remember();
    ctx.S.tables.push(t);
    ctx.sel = ctx.S.tables.length - 1;
    ctx.refresh();
    return;
  }
  if (ctx.sel >= 0) select(-1);
}

function move(e) {
  if (drawing.zone) {
    const p = svgPoint($('plan'), e);
    const x = snap5(p.x);
    const y = snap5(p.y);
    const [x0, y0] = zoneStart;
    drawing.zone = [Math.min(x, x0), Math.min(y, y0), Math.abs(x - x0), Math.abs(y - y0)];
    drawPlan();
    return;
  }
  if (!drag) return;
  const p = svgPoint($('plan'), e);
  const t = ctx.S.tables[drag.i];
  const nx = snap5(p.x - drag.dx);
  const ny = snap5(p.y - drag.dy);
  if (nx !== t.x || ny !== t.y) {
    t.x = nx;
    t.y = ny;
    drag.moved = true;
    ctx.refresh(true);
  }
}

function up() {
  if (drawing.zone) {
    const r = drawing.zone;
    drawing.zone = null;
    if (r[2] >= 40 && r[3] >= 40) ctx.S.zones.push(r);
    ctx.refresh();
    return;
  }
  if (!drag) return;
  if (drag.moved) remember(drag.orig);
  drag = null;
  ctx.refresh();
}

function key(e) {
  if (ctx.sel < 0) return;
  const t = ctx.S.tables[ctx.sel];
  const step = e.shiftKey ? 25 : 5;
  const mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
  if (mv) {
    e.preventDefault();
    remember();
    t.x += mv[0];
    t.y += mv[1];
    ctx.refresh();
  } else if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault();
    deleteSelected();
  } else if (e.key === 'r' || e.key === 'R') rotate();
  else if (e.key === 'Escape') {
    ctx.sel = -1;
    ctx.refresh();
  }
}

export function bindPlanPointer() {
  const svg = $('plan');
  svg.addEventListener('pointerdown', down);
  svg.addEventListener('pointermove', move);
  svg.addEventListener('pointerup', up);
  svg.addEventListener('pointercancel', up);
  svg.addEventListener('keydown', key);
}

/** Pulsante a due stati: aggiungi tavolo o zona libera. */
function toggle(id, on, onText, offText) {
  const b = $(id);
  b.setAttribute('aria-pressed', on);
  b.classList.toggle('p', on);
  b.textContent = on ? onText : offText;
}

export function bindModes() {
  $('add').onclick = () => {
    ctx.addMode = !ctx.addMode;
    toggle('add', ctx.addMode, 'Tocca la pianta…', 'Aggiungi tavolo');
    syncEditCursor();
  };
  $('zone').onclick = () => {
    ctx.zoneMode = !ctx.zoneMode;
    if (ctx.zoneMode && ctx.addMode) $('add').click();
    toggle('zone', ctx.zoneMode, 'Trascina sulla pianta…', 'Zona libera');
    syncEditCursor();
  };
}
