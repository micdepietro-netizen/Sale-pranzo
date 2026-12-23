// Arranging the tables.
import { fillRooms } from '../../layout/fill.js';
import { packParties } from '../../layout/pack.js';
import { partyRows } from '../../layout/rows.js';
import { QUADRATA } from '../../plan/rooms.js';
import { layoutFromText } from '../../state/layouttext.js';
import { ask } from '../controls/Confirm.jsx';
import { ctx, env, forget, remember, resById, rev, roomOf } from '../context.js';
import { save } from '../storage.js';
import { busy, notice } from '../view.js';
import { select } from './tables.js';

const FAILED = 'Non sono riuscito a disporre i tavoli. Riprova.';
const NOT_CLEARED = 'Non sono riuscito a svuotare la pianta. Riprova.';

/** Lets the page draw between two steps of a long calculation. */
const pause = () => new Promise((done) => setTimeout(done, 0));

/** Replaces the tables, remembering them, and rules if given, for undo. */
function place(tables, unplaced = [], rules) {
  remember(ctx.S.tables, rules);
  // A group may have been removed while its table was being placed.
  for (const t of tables) {
    if (t.p != null && !resById(t.p)) {
      t.p = null;
      delete t.pp;
    }
  }
  ctx.S.tables = tables;
  ctx.unplaced = unplaced;
  ctx.sel = -1;
}

/** Returns a function that goes back to the plan as it is now, if it was replaced. */
function checkpoint() {
  const { S, sel, unplaced, autoSplit, A, SIM, overlayURL, tNow } = ctx;
  const { tables } = S;
  const { party } = S.p;
  return () => {
    if (S.tables === tables) return;
    forget();
    S.tables = tables;
    S.p.party = party;
    // What was calculated for them, as calculating it again may fail again.
    Object.assign(ctx, { sel, unplaced, autoSplit, A, SIM, overlayURL, tNow });
    save();
    rev.value = rev.peek() + 1;
  };
}

/** Goes back to the plan of restore and says that the change failed. */
function fail(error, restore, message = FAILED) {
  console.error(error);
  restore();
  notice.value = message;
  return false;
}

/** Makes a change to the plan and redraws; false if that failed, leaving everything as it was. */
function redraw(change, message) {
  notice.value = '';
  const restore = checkpoint();
  try {
    change();
    ctx.refresh();
    return true;
  } catch (error) {
    return fail(error, restore, message);
  }
}

/** Runs a long calculation; false if it failed, leaving everything as it was. */
async function calculate(progress, work) {
  if (busy.peek()) return false;
  notice.value = '';
  busy.value = { progress };
  const restore = checkpoint();
  try {
    await pause();
    await work();
    ctx.refresh();
    return true;
  } catch (error) {
    return fail(error, restore);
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
    place(tables, [], { party: !!ctx.S.p.party });
    ctx.S.p.party = false;
  });
}

/** The long rows of a party in Quadrata; the other rooms stay. */
export function partyInQuadrata() {
  if (busy.peek()) return false;
  const kept = ctx.S.tables.filter((t) => roomOf(t) !== QUADRATA);
  return redraw(() => {
    place(kept.concat(partyRows(ctx.S.p)), [], { party: !!ctx.S.p.party });
    ctx.S.p.party = true;
  });
}

export async function clearPlan() {
  const yes = await ask({
    title: 'Svuotare la pianta?',
    text: 'Tutti i tavoli vengono tolti. Puoi riaverli con «Annulla».',
    action: 'Svuota',
  });
  if (!yes || busy.peek()) return false;
  return redraw(() => place([]), NOT_CLEARED);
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
