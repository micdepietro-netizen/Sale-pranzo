// Impostazioni di spazio, sale e simulazione.
import { ROOMS } from '../../plan/rooms.js';
import { $ } from '../dom.js';
import { ctx, rebuildFloor } from '../context.js';
import { drawPlan } from '../draw/plan.js';
import { save } from '../storage.js';

export function fillSettings() {
  const { p, sim, gen } = ctx.S;
  $('p-chair').value = p.chair;
  $('p-seat').value = p.seat;
  $('p-side').value = p.side || 35;
  $('p-wallc').value = p.wallc || 0;
  $('showDim').checked = p.dims !== false;
  $('p-main').value = p.main;
  $('p-wall').checked = p.wall;
  $('p-merge').checked = !!p.merge;
  $('p-rows').checked = p.rows !== false;
  $('p-party').checked = p.party;
  $('p-frow').value = p.frow;
  $('p-fside').value = p.fside;
  $('p-doors').checked = p.doors;
  $('p-comfort').value = p.comfort;
  ['open', 'last', 'close', 'reset', 'wait', 'order'].forEach((k) => ($('s-' + k).value = sim[k]));
  $('g-n').value = gen.n;
  $('g-mode').value = gen.mode;
  gen.m.forEach((v, k) => ($('g-m' + k).value = v));
  $('g-seed').value = gen.seed;
}

/** Ordini di riempimento proposti. */
export const FILL_ORDERS = ['QRS', 'QSR', 'RQS', 'RSQ', 'SRQ', 'SQR'];

export function bindSettings() {
  const p = () => ctx.S.p;
  const positive = (key, id) =>
    ($(id).onchange = (e) => {
      const v = +e.target.value;
      if (v > 0) {
        p()[key] = v;
        ctx.refresh();
      }
    });
  [
    ['chair', 'p-chair'],
    ['seat', 'p-seat'],
    ['side', 'p-side'],
    ['main', 'p-main'],
    ['frow', 'p-frow'],
    ['fside', 'p-fside'],
  ].forEach(([k, id]) => positive(k, id));
  $('p-wallc').onchange = (e) => {
    const v = +e.target.value;
    if (v >= 0) {
      p().wallc = v;
      ctx.refresh();
    }
  };
  $('p-doors').onchange = (e) => {
    p().doors = e.target.checked;
    rebuildFloor();
    ctx.refresh();
  };
  $('p-merge').onchange = (e) => {
    p().merge = e.target.checked;
    rebuildFloor();
    ctx.refresh();
  };
  $('p-party').onchange = (e) => {
    p().party = e.target.checked;
    ctx.refresh();
  };
  $('p-comfort').onchange = (e) => {
    p().comfort = e.target.value;
    save();
  };
  $('p-wall').onchange = (e) => {
    p().wall = e.target.checked;
    save();
  };
  $('p-rows').onchange = (e) => {
    p().rows = e.target.checked;
    save();
  };
  $('showDim').onchange = (e) => {
    p().dims = e.target.checked;
    drawPlan();
    save();
  };
  $('showAisle').onchange = () => drawPlan();
  $('s-order').innerHTML = FILL_ORDERS.map(
    (v) =>
      `<option value="${v}">${v
        .split('')
        .map((k) => ROOMS.find((R) => R.k === k).name)
        .join(', ')}</option>`,
  ).join('');
}
