// What can be done to the tables and the free zones of the plan.
import { heightOf, newTable, widthOf } from '../../tables/shape.js';
import { ctx, remember, rev, roomOf } from '../context.js';
import { snap5 } from '../dom.js';
import { busy } from '../view.js';

const selected = () => ctx.S.tables[ctx.sel];

/** Marks table i as touched, -1 for none. Nothing is calculated or saved. */
export function select(i) {
  if (i === ctx.sel) return;
  ctx.sel = i;
  rev.value = rev.peek() + 1;
}

/** One step of a drag: only the light calculation. */
export function moveTo(i, x, y) {
  const t = ctx.S.tables[i];
  if (busy.peek() || !t || (t.x === x && t.y === y)) return;
  t.x = x;
  t.y = y;
  ctx.refresh(true);
}

/**
 * The end of a drag. before is the text of the tables when it started, start the
 * place of the dragged one.
 */
export function drop(t, start, before) {
  if (t.x === start[0] && t.y === start[1]) return;
  remember(before);
  ctx.refresh();
}

/** A new table centered on the point, if that is inside a room. */
export function addAt(x, y) {
  if (busy.peek()) return false;
  const t = { ...newTable(), x: snap5(x - 40), y: snap5(y - 40) };
  if (roomOf(t) < 0) return false;
  remember();
  ctx.S.tables.push(t);
  ctx.sel = ctx.S.tables.length - 1;
  ctx.refresh();
  return true;
}

/** Changes the touched table, remembering it for undo if undoable. */
export function change(fn, undoable = true) {
  const t = selected();
  if (!t || busy.peek()) return;
  if (undoable) remember();
  fn(t);
  ctx.refresh();
}

/** Changes the shape of the touched table, keeping it centered where it was. */
export function modify(fn) {
  change((t) => {
    const cx = t.x + widthOf(t) / 2;
    const cy = t.y + heightOf(t) / 2;
    fn(t);
    t.k = Math.max(t.sh === 'U' ? 2 : 1, t.k);
    if (t.sh !== 'I') t.a = Math.max(1, t.a || 1);
    t.x = snap5(cx - widthOf(t) / 2);
    t.y = snap5(cy - heightOf(t) / 2);
  });
}

export const rotate = () => modify((t) => (t.rot = ((t.rot || 0) + 1) % 4));

export function deleteSelected() {
  if (!selected() || busy.peek()) return;
  remember();
  ctx.S.tables.splice(ctx.sel, 1);
  ctx.sel = -1;
  ctx.refresh();
}

/** Keeps the zone [x, y, w, h] unless a side is under 40 cm. */
export function addZone(r) {
  if (busy.peek() || r[2] < 40 || r[3] < 40) return;
  ctx.S.zones.push(r);
  ctx.refresh();
}

export function deleteZone(i) {
  if (busy.peek()) return;
  ctx.S.zones.splice(i, 1);
  ctx.refresh();
}
