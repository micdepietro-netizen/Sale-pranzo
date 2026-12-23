// Arranging the tables.
import { fillRooms } from '../../layout/fill.js';
import { packParties } from '../../layout/pack.js';
import { partyRows } from '../../layout/rows.js';
import { QUADRATA } from '../../plan/rooms.js';
import { ask } from '../controls/Confirm.jsx';
import { ctx, env, remember, roomOf } from '../context.js';
import { busy, notice } from '../view.js';

const FAILED = 'Non sono riuscito a disporre i tavoli. Riprova.';

/** Lets the page draw between two steps of a long calculation. */
const pause = () => new Promise((done) => setTimeout(done, 0));

/** Replaces the tables, remembering them for undo. */
function place(tables, unplaced = []) {
  remember();
  ctx.S.tables = tables;
  ctx.unplaced = unplaced;
  ctx.sel = -1;
}

/** Runs a long calculation; false if it failed, leaving everything as it was. */
async function calculate(progress, work) {
  if (busy.peek()) return false;
  notice.value = '';
  busy.value = { progress };
  try {
    await pause();
    await work();
    ctx.refresh();
    return true;
  } catch (error) {
    console.error(error);
    notice.value = FAILED;
    return false;
  } finally {
    busy.value = null;
  }
}

/** A table for each group, in the best places found. */
export function autoArrange() {
  return calculate(0, async () => {
    const progress = (f) => (busy.value = { progress: f });
    const best = await packParties(ctx.S.res, ctx.S.tables, env(), { pause, progress });
    place(best.tables, best.missing);
    ctx.autoSplit = best.split;
  });
}

/** The most seats the rooms take; the party rules do not apply to it. */
export function fillCapacity() {
  return calculate(null, async () => {
    const e = env();
    const tables = await fillRooms({ ...e, p: { ...e.p, party: false } }, { pause });
    ctx.S.p.party = false;
    place(tables);
  });
}

/** The long rows of a party in Quadrata; the other rooms stay. */
export function partyInQuadrata() {
  if (busy.peek()) return false;
  const kept = ctx.S.tables.filter((t) => roomOf(t) !== QUADRATA);
  place(kept.concat(partyRows(ctx.S.p)));
  ctx.S.p.party = true;
  ctx.refresh();
  return true;
}

export async function clearPlan() {
  const yes = await ask({
    title: 'Svuotare la pianta?',
    text: 'Tutti i tavoli vengono tolti. Puoi riaverli con «Annulla».',
    action: 'Svuota',
  });
  if (!yes || busy.peek()) return false;
  place([]);
  ctx.refresh();
  return true;
}
