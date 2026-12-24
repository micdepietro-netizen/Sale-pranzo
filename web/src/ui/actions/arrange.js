// The long calculations that arrange the tables.
import { fillRooms } from '../../layout/fill.js';
import { packParties } from '../../layout/pack.js';
import { canonical } from '../../sync/doc.js';
import { ctx, env, forget, remember, rememberSaid, resById, rev } from '../context.js';
import { save } from '../storage.js';
import { busy, notice } from '../view.js';

const FAILED = 'Non sono riuscito a disporre i tavoli. Riprova.';
const CHANGED = 'La serata è cambiata mentre disponevo i tavoli. Riprova.';

/** Lets the page draw between two steps of a long calculation. */
const pause = () => new Promise((done) => setTimeout(done, 0));

/** Replaces the tables, remembering them, and rules if given, for undo. */
export function place(tables, unplaced = [], rules) {
  remember(ctx.S.tables, rules);
  rememberSaid();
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
export function checkpoint() {
  const { S, sel, unplaced, autoSplit, A, SIM, tNow } = ctx;
  const { tables } = S;
  const { party } = S.p;
  return () => {
    if (S.tables === tables) return;
    forget();
    S.tables = tables;
    S.p.party = party;
    // What was calculated for them, as calculating it again may fail again.
    Object.assign(ctx, { sel, unplaced, autoSplit, A, SIM, tNow });
    save();
    rev.value = rev.peek() + 1;
  };
}

/** Goes back to the plan of restore and says that the change failed. */
export function fail(error, restore, message = FAILED) {
  console.error(error);
  restore();
  notice.value = message;
  return false;
}

/** What an arrangement is computed from: others may change it meanwhile. */
function inputs() {
  const { tables, res, zones, p, sim } = ctx.S;
  const byId = [...tables].sort((a, b) => String(a.id).localeCompare(String(b.id)));
  return canonical([byId, res, zones, p, sim.order]);
}

/**
 * Runs a long calculation, which returns what applies its result. A result
 * computed from what has changed since is not applied: calculated once more,
 * and if that changes too, nothing is. False when nothing was applied, leaving
 * everything as it is.
 */
async function calculate(progress, work) {
  if (busy.peek()) return false;
  notice.value = '';
  busy.value = { progress };
  let restore;
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      busy.value = { progress };
      await pause();
      const from = inputs();
      const apply = await work();
      if (inputs() !== from) continue;
      restore = checkpoint();
      apply();
      ctx.refresh();
      return true;
    }
    notice.value = CHANGED;
    return false;
  } catch (error) {
    return fail(error, restore ?? (() => {}));
  } finally {
    busy.value = null;
  }
}

/**
 * The arrangement of the sample evening at the first opening, still by the old
 * search: no number of tables has been given yet, which the new engine needs.
 */
export function firstArrange() {
  return calculate(0, async () => {
    const progress = (f) => (busy.value = { progress: f });
    const best = await packParties(ctx.S.res, ctx.S.tables, env(), { pause, progress });
    return () => {
      place(best.tables, best.missing);
      ctx.autoSplit = best.split;
    };
  });
}

/** The most seats the rooms take; the party rules do not apply to it. */
export function fillCapacity() {
  return calculate(null, async () => {
    const e = env();
    const tables = await fillRooms({ ...e, p: { ...e.p, party: false } }, { pause });
    return () => {
      place(tables, [], { party: !!ctx.S.p.party });
      ctx.S.p.party = false;
    };
  });
}
