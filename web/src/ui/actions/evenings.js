// The saved evenings: the server's while connected, this device's otherwise.
import { deleteEvening, eveningNames, loadEvening, saveEvening } from '../../state/evenings.js';
import { ctx, rebuildFloor, remember } from '../context.js';
import { deleteEvening as deleteShared, openEvening, saveEvening as saveShared } from '../live/connection.js';
import { live } from '../live/state.js';
import { select } from './tables.js';

const clearResults = () => {
  ctx.unplaced = [];
  ctx.autoSplit = [];
};

/** Most recently saved first on this device; the server has its own order. */
export async function list() {
  if (live.api) return live.list.map(({ name, savedAt, by }) => ({ name, savedAt, by }));
  return eveningNames(ctx.S).map((name) => ({ name, savedAt: ctx.S.scen[name].savedAt }));
}

/** Saves what is on screen under the name, which becomes the open evening. */
export async function save(name) {
  if (live.api) return saveShared(name);
  saveEvening(ctx.S, name);
  ctx.S.name = name;
  ctx.refresh();
}

export async function open(name) {
  if (live.api) {
    select(-1);
    clearResults();
    return openEvening(name);
  }
  if (!ctx.S.scen[name]) return;
  select(-1);
  remember();
  loadEvening(ctx.S, name);
  ctx.S.name = name;
  clearResults();
  rebuildFloor();
  ctx.refresh();
}

export async function remove(name) {
  if (live.api) await deleteShared(name);
  else if (deleteEvening(ctx.S, name)) ctx.refresh();
}
