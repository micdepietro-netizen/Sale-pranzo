// The saved evenings. Promises, as the ones shared on a server will be.
import { deleteEvening, eveningNames, loadEvening, saveEvening } from '../../state/evenings.js';
import { ctx, rebuildFloor, remember } from '../context.js';
import { select } from './tables.js';

/** Most recently saved first. */
export async function list() {
  return eveningNames(ctx.S).map((name) => ({ name, savedAt: ctx.S.scen[name].savedAt }));
}

/** Saves what is on screen under the name, which becomes the open evening. */
export async function save(name) {
  saveEvening(ctx.S, name);
  ctx.S.name = name;
  ctx.refresh();
}

export async function open(name) {
  if (!ctx.S.scen[name]) return;
  select(-1);
  remember();
  loadEvening(ctx.S, name);
  ctx.S.name = name;
  ctx.unplaced = [];
  ctx.autoSplit = [];
  rebuildFloor();
  ctx.refresh();
}

export async function remove(name) {
  if (deleteEvening(ctx.S, name)) ctx.refresh();
}
