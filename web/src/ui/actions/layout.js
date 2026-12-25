// Arranging the tables.
import { MAX_SLIDE } from '../../evening/moves.js';
import { partyRows } from '../../layout/rows.js';
import { QUADRATA } from '../../plan/rooms.js';
import { layoutFromText } from '../../state/layouttext.js';
import { modulesOf } from '../../tables/shape.js';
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

const within = (a, b, far) =>
  modulesOf(a).some(([x, y]) => modulesOf(b).some(([u, v]) => far(Math.abs(x - u), Math.abs(y - v))));
const overlaps = (a, b) => within(a, b, (dx, dy) => dx < 80 && dy < 80);
const reaches = (a, b) => within(a, b, (dx, dy) => Math.hypot(dx, dy) <= MAX_SLIDE);

/**
 * With the doors open a table of another room may be made of modules that come
 * from Quadrata, or go there: when those records go, so does that time, unless
 * another record that stays uses the place then.
 */
function untied(kept, gone) {
  return kept.map((t) => {
    const alone = (other) => !kept.some((v) => v !== t && overlaps(v, t) && other(v));
    const from = gone.some((u) => u.e !== undefined && u.e === t.s && reaches(t, u));
    const to = gone.some((u) => u.s !== undefined && u.s === t.e && reaches(t, u));
    const start = from && alone((v) => (v.s ?? -Infinity) < t.s);
    const end = to && alone((v) => (v.e ?? Infinity) > t.e);
    if (!start && !end) return t;
    const out = { ...t };
    if (start) {
      delete out.s;
      delete out.done;
    }
    if (end) delete out.e;
    return out;
  });
}

/** The long rows of a party in Quadrata; the other rooms stay. */
export function partyInQuadrata() {
  if (busy.peek()) return false;
  const others = ctx.S.tables.filter((t) => roomOf(t) !== QUADRATA);
  const gone = ctx.S.tables.filter((t) => roomOf(t) === QUADRATA);
  const kept = ctx.S.p.doors ? untied(others, gone) : others;
  return redraw(() => {
    place(kept.concat(partyRows(ctx.S.p)), [], { party: !!ctx.S.p.party });
    ctx.S.p.party = true;
  });
}

const REPLACE = { title: 'Sostituire la pianta?', action: 'Sostituisci' };

/** Asks before "Capienza massima" and "Festa", if they take some table away. */
const mayReplace = async (gone) => !gone.length || ((await ask(REPLACE)) && !busy.peek());
export const mayFill = () => mayReplace(ctx.S.tables);
export const mayParty = () => mayReplace(ctx.S.tables.filter((t) => roomOf(t) === QUADRATA));

export async function clearPlan() {
  const yes = await ask({
    title: 'Svuotare la pianta?',
    text: 'Tutti i tavoli vengono tolti. Puoi riaverli con «Annulla».',
    action: 'Svuota',
    danger: true,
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
