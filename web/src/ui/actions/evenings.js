// The saved evenings: the server's while connected, this device's otherwise.
import { entryOf } from '../../state/entries.js';
import { deleteEvening, eveningNames, isOpen, loadEvening, saveEvening } from '../../state/evenings.js';
import { toDoc } from '../../sync/doc.js';
import { ctx, forgetArrangement, forgetHistory, rebuildFloor, rememberDate, rememberEvening } from '../context.js';
import {
  createEvening,
  deleteEvening as deleteShared,
  leftShared,
  newTableId,
  openEvening,
  saveEvening as saveShared,
} from '../live/connection.js';
import { live } from '../live/state.js';
import { busy } from '../view.js';
import { select } from './tables.js';

/** Old versions kept double spaces: the same name written well is not another. */
const collapse = (name) => name.replace(/\s+/g, ' ').trim();

/** Most recently saved first on this device; the server has its own order. */
export async function list() {
  // A server older than the dates sends neither the date nor the groups.
  if (live.api)
    return live.list.map(({ name, savedAt, by, date, groups }) => ({
      name,
      savedAt,
      by,
      date: entryOf({ date }, 'date'),
      groups,
    }));
  return eveningNames(ctx.S).map((name) => {
    const { savedAt, date, res } = ctx.S.scen[name];
    return { name, savedAt, date: entryOf({ date }, 'date'), groups: res?.length };
  });
}

/** Saves what is on screen under the name, which becomes the open evening. */
export async function save(name) {
  if (live.api) return saveShared(name);
  // A copy is another evening: what was done on the original is not taken back on it.
  if (isOpen(ctx.S) && collapse(name) !== collapse(ctx.S.name)) forgetHistory();
  saveEvening(ctx.S, name);
  if (name !== ctx.S.name) leftShared();
  ctx.S.name = name;
  ctx.S.opened = name;
  ctx.refresh();
}

export async function open(name) {
  if (busy.peek()) return;
  if (live.api) return openShared(name);
  if (!ctx.S.scen[name]) return;
  select(-1);
  const opened = rememberEvening();
  // Another plan, also when its name is that of the evening shared last.
  leftShared();
  loadEvening(ctx.S, name);
  ctx.S.name = name;
  ctx.S.opened = name;
  forgetArrangement();
  rebuildFloor();
  opened();
  ctx.refresh();
}

/**
 * Opens an evening of the server. Nothing can be changed while it loads, as it
 * would be lost; the wait can be given up, and then nothing happens.
 */
async function openShared(name) {
  let wanted = true;
  let stop;
  const givenUp = new Promise((resolve) => (stop = resolve));
  const giveUp = () => {
    wanted = false;
    busy.value = null;
    stop(false);
  };
  const wait = { progress: null, text: 'Apro la serata…', giveUp };
  busy.value = wait;
  try {
    const loaded = openEvening(name, () => wanted).then(() => true);
    if (!(await Promise.race([loaded, givenUp]))) return;
    select(-1);
    // What others do in it cannot be undone from here.
    forgetHistory();
  } finally {
    if (busy.peek() === wait) busy.value = null;
  }
}

/** Changes the date of the open evening, saved or not; "Annulla" takes it back. */
export function setDate(date) {
  if (date === ctx.S.sim.date) return;
  rememberDate(date);
  ctx.S.sim.date = date;
  ctx.refresh();
}

/**
 * Saves a copy of the evening on screen under another name and with another
 * date, and opens it. What happened on the day of the original stays with it:
 * arrivals, departures and the moves done; the tables brought from storage are
 * there from the start. Without a server the original is
 * saved first, so that none of that is lost.
 */
export async function saveCopy(name, date) {
  const { S } = ctx;
  const tables = structuredClone(S.tables);
  const res = structuredClone(S.res);
  for (const t of tables) {
    delete t.done;
    delete t.brought;
    delete t.carried;
  }
  for (const r of res) {
    delete r.arr;
    delete r.left;
    delete r.sentBy;
  }
  const sim = { ...S.sim, date };
  if (live.api) {
    await createEvening(name, toDoc({ ...S, tables, res, sim }, newTableId), false);
    return openShared(name);
  }
  // S is still the original: saved with what is on screen.
  saveEvening(S, S.name);
  forgetHistory();
  leftShared();
  Object.assign(S, { tables, res, sim, name, opened: name });
  delete S.sim.sharedAs;
  saveEvening(S, name);
  ctx.refresh();
}

/**
 * Opens a new evening without reservations and tables, with the rooms and the
 * settings of the open one. On the server it exists at once: false when keep and
 * one of that name is there already, and then nothing changes.
 */
export async function create(name, date, keep) {
  if (busy.peek()) return true;
  const { S } = ctx;
  const next = { ...S, tables: [], res: [], sim: { ...S.sim, date } };
  if (live.api) {
    if (!(await createEvening(name, toDoc(next), keep))) return false;
    await openShared(name);
    return true;
  }
  select(-1);
  const opened = rememberEvening(S.scen[name] ? undefined : name);
  leftShared();
  Object.assign(S, { tables: next.tables, res: next.res, name, opened: name });
  S.sim.date = date;
  delete S.sim.sharedAs;
  delete S.unarranged;
  forgetArrangement();
  saveEvening(S, name);
  opened();
  ctx.refresh();
  return true;
}

export async function remove(name) {
  if (live.api) return deleteShared(name);
  if (!deleteEvening(ctx.S, name)) return;
  if (ctx.S.opened === name) delete ctx.S.opened;
  ctx.refresh();
}
