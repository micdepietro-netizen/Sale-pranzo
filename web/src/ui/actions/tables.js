// What can be done to the tables and the free zones of the plan.
import { standOf } from '../../evening/stand.js';
import { heightOf, newTable, widthOf } from '../../tables/shape.js';
import { reseat, setSeats } from '../../tables/sides.js';
import { ctx, remember, rememberZones, rev, roomOf } from '../context.js';
import { snap5 } from '../dom.js';
import { busy } from '../view.js';

const selected = () => ctx.S.tables[ctx.sel];

// A table is marked first, and only then has its card open: the card is always
// that of the marked table. Nothing is calculated or saved.
function mark(i, card) {
  if (i === ctx.sel && card === ctx.card) return;
  ctx.sel = i;
  ctx.card = card;
  rev.value = rev.peek() + 1;
}

/** Marks table i as touched, -1 for none. The card of another table closes. */
export const select = (i) => mark(i, i === ctx.sel && ctx.card);

/** Marks table i and opens its card. */
export const openCard = (i) => mark(i, true);

/** The marked table goes on in record i, -1 for none: its card goes with it. */
export const follow = (i) => mark(i, i >= 0 && ctx.card);

/** What one table has in common with every record of it. */
const FORM = ['sh', 'k', 'a', 'rot', 'mir'];

/** Where the records `members` are now: another device may have sent new copies. */
const current = (members) =>
  members.map((u) => (ctx.S.tables.includes(u) ? u : ctx.S.tables.find((v) => u.id && v.id === u.id))).filter(Boolean);

/**
 * One step of a drag: only the light calculation. members are the records of
 * the dragged table, as they were when it was taken.
 */
export function moveTo(i, x, y, members = []) {
  const t = ctx.S.tables[i];
  if (busy.peek() || !t || (t.x === x && t.y === y)) return;
  const [dx, dy] = [x - t.x, y - t.y];
  for (const u of new Set([...current(members), t])) {
    u.x += dx;
    u.y += dy;
  }
  ctx.refresh(true);
}

/**
 * The end of a drag of table t, which started at [x, y]. Undo takes back that
 * move alone, not what other devices did meanwhile.
 */
export function drop(t, [x, y], members = []) {
  const [dx, dy] = [t.x - x, t.y - y];
  if (dx || dy) {
    const moved = new Set([...current(members), t]);
    remember(ctx.S.tables.map((u) => (moved.has(u) ? { ...u, x: u.x - dx, y: u.y - dy } : u)));
  }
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
  ctx.card = true;
  ctx.refresh();
  return true;
}

/**
 * Carries what a change did to `t` to the other records of the same table: its
 * form, its place and whether it is fixed. Group and chairs stay their own,
 * and so do the seats chosen by hand while the new form has the same sides.
 */
function together(t, was, others) {
  const reformed = FORM.some((key) => t[key] !== was[key]);
  for (const u of others) {
    if (reformed) {
      const before = { ...u };
      for (const key of [...FORM, 'x', 'y']) u[key] = t[key];
      reseat(u, before);
    } else {
      u.x += t.x - was.x;
      u.y += t.y - was.y;
    }
    if (t.lock !== was.lock) u.lock = t.lock;
  }
}

/** Changes the touched table, remembering it for undo if undoable. */
export function change(fn, undoable = true) {
  const t = selected();
  if (!t || busy.peek()) return;
  if (undoable) remember();
  const others = standOf(ctx.S.tables, t).filter((u) => u !== t);
  const was = { ...t };
  fn(t);
  reseat(t, was);
  together(t, was, others);
  ctx.refresh();
}

/** Writes the seats by side. fixed: the person chose numbers, so the table is fixed by itself. */
export function chooseSeats(t, sides, manual, fixed) {
  setSeats(t, sides, manual);
  if (fixed) t.lock = 1;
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
  const gone = new Set(standOf(ctx.S.tables, selected()));
  ctx.S.tables = ctx.S.tables.filter((t) => !gone.has(t));
  ctx.sel = -1;
  ctx.refresh();
}

/** Keeps the zone [x, y, w, h] unless a side is under 40 cm. */
export function addZone(r) {
  if (busy.peek() || r[2] < 40 || r[3] < 40) return;
  rememberZones();
  ctx.S.zones.push(r);
  ctx.refresh();
}

export function deleteZone(i) {
  // The zone touched may be gone, removed by another device meanwhile.
  if (busy.peek() || !ctx.S.zones[i]) return;
  rememberZones();
  ctx.S.zones.splice(i, 1);
  ctx.refresh();
}
