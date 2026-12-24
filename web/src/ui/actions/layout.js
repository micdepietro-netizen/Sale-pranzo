// Arranging the tables.
import { partyRows } from '../../layout/rows.js';
import { QUADRATA } from '../../plan/rooms.js';
import { layoutFromText } from '../../state/layouttext.js';
import { ask } from '../controls/Confirm.jsx';
import { ctx, forgetArrangement, remember, roomOf } from '../context.js';
import { busy, notice } from '../view.js';
import { checkpoint, fail, place } from './arrange.js';
import { select } from './tables.js';

export { fillCapacity, firstArrange } from './arrange.js';
export { autoArrange, redoFromZero } from './proposals.js';

const NOT_CLEARED = 'Non sono riuscito a svuotare la pianta. Riprova.';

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
  forgetArrangement();
  ctx.refresh();
}
