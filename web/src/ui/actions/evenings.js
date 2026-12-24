// The saved evenings. Promises, as the ones shared on a server will be.
import { deleteEvening, eveningNames, loadEvening, saveEvening } from '../../state/evenings.js';
import { ctx, forgetArrangement, rebuildFloor, rememberEvening } from '../context.js';
import { busy } from '../view.js';
import { select } from './tables.js';

/** Most recently saved first. */
export async function list() {
  return eveningNames(ctx.S).map((name) => ({ name, savedAt: ctx.S.scen[name].savedAt }));
}

/** Saves what is on screen under the name, which becomes the open evening. */
export async function save(name) {
  saveEvening(ctx.S, name);
  ctx.S.name = name;
  ctx.S.opened = name;
  ctx.refresh();
}

export async function open(name) {
  if (busy.peek() || !ctx.S.scen[name]) return;
  select(-1);
  const opened = rememberEvening();
  loadEvening(ctx.S, name);
  ctx.S.name = name;
  ctx.S.opened = name;
  forgetArrangement();
  rebuildFloor();
  opened();
  ctx.refresh();
}

export async function remove(name) {
  if (!deleteEvening(ctx.S, name)) return;
  if (ctx.S.opened === name) delete ctx.S.opened;
  ctx.refresh();
}
