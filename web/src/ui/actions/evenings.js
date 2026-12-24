// The saved evenings: the server's while connected, this device's otherwise.
import { deleteEvening, eveningNames, loadEvening, saveEvening } from '../../state/evenings.js';
import { ctx, forgetArrangement, forgetHistory, rebuildFloor, rememberEvening } from '../context.js';
import {
  deleteEvening as deleteShared,
  leftShared,
  openEvening,
  saveEvening as saveShared,
} from '../live/connection.js';
import { live } from '../live/state.js';
import { busy } from '../view.js';
import { select } from './tables.js';

/** Most recently saved first on this device; the server has its own order. */
export async function list() {
  if (live.api) return live.list.map(({ name, savedAt, by }) => ({ name, savedAt, by }));
  return eveningNames(ctx.S).map((name) => ({ name, savedAt: ctx.S.scen[name].savedAt }));
}

/** Saves what is on screen under the name, which becomes the open evening. */
export async function save(name) {
  if (live.api) return saveShared(name);
  saveEvening(ctx.S, name);
  if (name !== ctx.S.name) leftShared();
  ctx.S.name = name;
  ctx.S.opened = name;
  ctx.refresh();
}

export async function open(name) {
  if (busy.peek()) return;
  if (live.api) {
    select(-1);
    forgetArrangement();
    await openEvening(name);
    // What others do in it cannot be undone from here.
    forgetHistory();
    return;
  }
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

export async function remove(name) {
  if (live.api) return deleteShared(name);
  if (!deleteEvening(ctx.S, name)) return;
  if (ctx.S.opened === name) delete ctx.S.opened;
  ctx.refresh();
}
