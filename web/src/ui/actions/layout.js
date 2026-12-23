// Arranging the tables.
import { packParties } from '../../layout/pack.js';
import { layoutFromText } from '../../state/layouttext.js';
import { ctx, env, remember } from '../context.js';
import { busy } from '../view.js';
import { select } from './tables.js';

/** Lets the page draw between two steps of a long calculation. */
const pause = () => new Promise((done) => setTimeout(done, 0));

/** A table for each group, in the best places found. */
export async function autoArrange() {
  busy.value = { progress: null };
  try {
    await pause();
    const progress = (f) => (busy.value = { progress: f });
    const best = await packParties(ctx.S.res, ctx.S.tables, env(), { pause, progress });
    remember();
    ctx.S.tables = best.tables;
    ctx.unplaced = best.missing;
    ctx.autoSplit = best.split;
    ctx.sel = -1;
    ctx.refresh();
  } finally {
    busy.value = null;
  }
}

/** Puts the tables of the text on the plan. Returns the error to show, if any ('' while busy). */
export function loadLayout(text) {
  if (busy.peek()) return '';
  let tables;
  try {
    tables = layoutFromText(text);
  } catch {
    return 'Testo non valido: incolla quello ottenuto con «Copia».';
  }
  select(-1);
  remember();
  ctx.S.tables = tables;
  ctx.unplaced = [];
  ctx.autoSplit = [];
  ctx.refresh();
}
