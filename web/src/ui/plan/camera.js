// What part of the plan is on screen. A camera is the plan centimeters at the
// top left of the screen and the pixels per centimeter.
import { ROOMS } from '../../plan/rooms.js';

const WALL = 25;
const MARGIN = 4;
const MAX_SCALE = 1.6;
// Under these the plan cannot be read: what does not fit is reached by panning.
const MIN_ROOM_SCALE = 0.3;
const MIN_ALL_SCALE = 0.1;
const MIN_FREE = 120;

/** Outer walls of the given rooms: [left, top, right, bottom]. */
const walls = (rooms) => [
  Math.min(...rooms.map((r) => r.x)) - WALL,
  Math.min(...rooms.map((r) => r.y)) - WALL,
  Math.max(...rooms.map((r) => r.x + r.w)) + WALL,
  Math.max(...rooms.map((r) => r.y + r.h)) + WALL,
];
const [X0, Y0, X1, Y1] = walls(ROOMS);

const free = (a) => ({ w: a.w - a.left - a.right - 2 * MARGIN, h: a.h - a.top - a.bottom - 2 * MARGIN });
const allScale = (a) => Math.max(MIN_ALL_SCALE, Math.min(free(a).w / (X1 - X0), free(a).h / (Y1 - Y0)));

const clamp = (v, a, b) => Math.min(Math.max(v, Math.min(a, b)), Math.max(a, b));

/** The floor of the building with its walls, in parts that do not overlap. */
const PARTS = [
  [X0, Y0, ROOMS[1].x - WALL, ROOMS[0].y + ROOMS[0].h + WALL],
  [ROOMS[1].x - WALL, Y0, X1, ROOMS[1].y + ROOMS[1].h + WALL],
  [ROOMS[2].x - WALL, ROOMS[1].y + ROOMS[1].h + WALL, X1, Y1],
];
/** Where a view that has strayed is pulled back to. */
const ANCHORS = PARTS.concat([[X0, Y0, X1, Y1]]).map(([l, t, r, b]) => [(l + r) / 2, (t + b) / 2]);

/**
 * The part of the screen the limit counts: the free area, or all of it when the
 * controls leave only a sliver.
 */
function counted(a) {
  const { w, h } = free(a);
  if (w < MIN_FREE || h < MIN_FREE) return { left: 0, top: 0, w: a.w, h: a.h };
  return { left: a.left + MARGIN, top: a.top + MARGIN, w, h };
}

/** Square centimeters of building in the counted part. */
function shown({ x, y, k }, a) {
  const { w, h, ...at } = counted(a);
  const left = x + at.left / k;
  const top = y + at.top / k;
  return PARTS.reduce((sum, [l, t, r, b]) => {
    const across = Math.min(left + w / k, r) - Math.max(left, l);
    const down = Math.min(top + h / k, b) - Math.max(top, t);
    return sum + Math.max(0, across) * Math.max(0, down);
  }, 0);
}

/** The views with a part of the building in the middle. */
function centers(k, a) {
  const { left, top, w, h } = counted(a);
  return ANCHORS.map(([x, y]) => ({ x: x - (left + w / 2) / k, y: y - (top + h / 2) / k, k }));
}

/**
 * Square centimeters of building a view must show: a quarter of the counted
 * part, or as much as the zoom allows.
 */
function needed(k, a) {
  const { w, h } = counted(a);
  return Math.min((w * h) / k / k / 4, Math.max(...centers(k, a).map((c) => shown(c, a)))) - 1e-6;
}

/** The last view on the way from one to another that shows enough. */
function approach(from, to, a, enough) {
  if (shown(to, a) >= enough) return to;
  const at = (f) => ({ x: from.x + (to.x - from.x) * f, y: from.y + (to.y - from.y) * f, k: from.k });
  let low = 0;
  let high = 1;
  for (let i = 0; i < 30; i++) {
    const mid = (low + high) / 2;
    if (shown(at(mid), a) >= enough) low = mid;
    else high = mid;
  }
  return at(low);
}

/** The closest view that shows enough of the building. */
export function limit(cam, a) {
  const need = needed(cam.k, a);
  if (shown(cam, a) >= need) return cam;
  let best = cam;
  let shortest = Infinity;
  for (const center of centers(cam.k, a)) {
    // One axis at a time first, so a view slides along the limit.
    for (const to of [{ ...cam, x: center.x }, { ...cam, y: center.y }, center]) {
      if (shown(to, a) < need) continue;
      const found = approach(to, cam, a, need);
      const length = Math.hypot(found.x - cam.x, found.y - cam.y);
      if (length < shortest) [best, shortest] = [found, length];
    }
  }
  return best;
}

/** Keeps the plan in reach: inside the free area when it fits, covering it when it does not. */
function within({ x, y, k }, a) {
  return {
    x: clamp(x, X0 - (a.left + MARGIN) / k, X1 - (a.w - a.right - MARGIN) / k),
    y: clamp(y, Y0 - (a.top + MARGIN) / k, Y1 - (a.h - a.bottom - MARGIN) / k),
    k,
  };
}

/**
 * Where the screen starts, along one axis, so that the plan from a to b is
 * centered in the free space, or shows its start when it is larger.
 */
const centered = (a, b, k, at, space) => ((b - a) * k <= space ? (a + b) / 2 - (at + space / 2) / k : a - at / k);

/**
 * The view of one room, or of them all. All rooms share the scale at which the
 * plan fills the free height, never under min. A plan taller than that starts at
 * the top of the room, or of the building with fromTop.
 */
export function roomCamera(room, area, { min = MIN_ROOM_SCALE, fromTop = false } = {}) {
  const space = free(area);
  const left = area.left + MARGIN;
  const top = area.top + MARGIN;
  if (room === 'all') {
    const k = allScale(area);
    // A wide area keeps the plan at the top, so the corner under Saletta stays free.
    const y = space.w > space.h ? Y0 - top / k : centered(Y0, Y1, k, top, space.h);
    return { x: centered(X0, X1, k, left, space.w), y, k };
  }
  const k = Math.max(min, space.h / (Y1 - Y0));
  const [from, roomTop, to] = walls([ROOMS[room]]);
  // Every room starts at the top of the plan, unless the plan is too tall.
  const y = (fromTop || (Y1 - Y0) * k <= space.h + 1 ? Y0 : roomTop) - top / k;
  return within({ x: centered(from, to, k, left, space.w), y, k }, area);
}

/** The arrows of the two entrances, outside the walls: [left, top, right, bottom]. */
const ARROWS = [
  [1286, 695, 1322, 745],
  [1307, 1062, 1357, 1098],
];
const SHOWN = PARTS.concat(ARROWS);

/**
 * The view of the whole plan, as large as it goes with no wall, floor or arrow
 * under one of the boxes, all at the bottom left of the area: at the top, in the
 * middle or as far to the right as it takes. right is the first pixel of the
 * plan lower than y.
 */
export function fitClear(area, boxes, gap, y) {
  const top = area.top + MARGIN;
  const from = area.left + MARGIN;
  const to = area.w - area.right - MARGIN;
  // Where the plan can start and keep clear: furthest to the right is best.
  const last = (k) => to - (X1 - X0) * k;
  const clear = (k, x) =>
    boxes.every(([, boxTop, boxRight]) =>
      SHOWN.every(
        ([l, , , b]) => x + (l - X0) * k >= boxRight + gap - 1e-6 || top + (b - Y0) * k <= boxTop - gap + 1e-6,
      ),
    );
  let low = MIN_ALL_SCALE;
  let high = allScale(area);
  if (clear(high, last(high))) low = high;
  else {
    for (let i = 0; i < 30; i++) {
      const mid = (low + high) / 2;
      if (clear(mid, last(mid))) low = mid;
      else high = mid;
    }
  }
  const k = low;
  let x = Math.max(from, (from + last(k)) / 2);
  if (!clear(k, x)) {
    let left = x;
    x = last(k);
    for (let i = 0; i < 30; i++) {
      const mid = (left + x) / 2;
      if (clear(k, mid)) x = mid;
      else left = mid;
    }
  }
  const lower = SHOWN.filter(([, , , b]) => top + (b - Y0) * k > y);
  const right = x + (Math.min(...lower.map(([l]) => l)) - X0) * k;
  return { view: { x: X0 - x / k, y: Y0 - top / k, k }, right };
}

/** Zoom by factor around the screen point px, py. */
export function zoomAt(cam, px, py, factor, area) {
  const k = clamp(cam.k * factor, allScale(area), MAX_SCALE);
  return limit({ x: cam.x + px / cam.k - px / k, y: cam.y + py / cam.k - py / k, k }, area);
}

/**
 * Moves the plan by dx, dy screen pixels, or less at the limit, never more. A
 * view already outside the limit does not go further.
 */
export function pan(cam, dx, dy, area) {
  const need = needed(cam.k, area);
  const move = (from, to) => approach(from, to, area, Math.min(need, shown(from, area)));
  const across = move(cam, { ...cam, x: cam.x - dx / cam.k });
  return move(across, { ...across, y: across.y - dy / across.k });
}

/** The smallest move that brings the rectangle bb into the free area. */
export function reveal(cam, [x, y, w, h], area) {
  const shift = (at, size, from, to) => {
    if (at < from) return at - from;
    // A rectangle larger than the area shows its start.
    return Math.max(0, Math.min(at + size - to, at - from));
  };
  const gap = 2 * MARGIN;
  const dx = shift((x - cam.x) * cam.k, w * cam.k, area.left + gap, area.w - area.right - gap);
  const dy = shift((y - cam.y) * cam.k, h * cam.k, area.top + gap, area.h - area.bottom - gap);
  return dx || dy ? pan(cam, -dx, -dy, area) : cam;
}

/**
 * The view with the rectangle bb inside the free area: the smallest move, and
 * a zoom out only for a rectangle that does not fit.
 */
export function bringIn(cam, bb, area) {
  const [x, y, w, h] = bb;
  const space = free(area);
  const fits = Math.min((space.w - 4 * MARGIN) / w, (space.h - 4 * MARGIN) / h);
  const k = Math.max(allScale(area), Math.min(cam.k, fits));
  if (k === cam.k) return reveal(cam, bb, area);
  const px = area.left + MARGIN + space.w / 2;
  const py = area.top + MARGIN + space.h / 2;
  return limit({ x: x + w / 2 - px / k, y: y + h / 2 - py / k, k }, area);
}

/** Screen pixels kept between a table and what would hide it. */
const GAP = 2 * MARGIN;
const SHRINK = 0.97;

/** The moves along one axis worth trying: none, and against each edge. */
function moves(boxes, controls, region, from, to) {
  const min = region[from] + GAP - Math.min(...boxes.map((b) => b[from]));
  const max = region[to] - GAP - Math.max(...boxes.map((b) => b[to]));
  if (min > max) return [];
  const found = new Set([clamp(0, min, max), min, max]);
  for (const c of controls) {
    for (const b of boxes) {
      for (const d of [c[to] + GAP - b[from], c[from] - GAP - b[to]]) if (d >= min && d <= max) found.add(d);
    }
  }
  return [...found].sort((a, b) => Math.abs(a) - Math.abs(b));
}

/** The shortest move of the boxes that leaves them all clear of the controls. */
function shortest(boxes, controls, region, accept) {
  const down = moves(boxes, controls, region, 1, 3);
  const near = GAP - 1e-6;
  const hidden = (dx, dy) =>
    boxes.some((b) =>
      controls.some(
        (c) => b[0] + dx < c[2] + near && b[2] + dx > c[0] - near && b[1] + dy < c[3] + near && b[3] + dy > c[1] - near,
      ),
    );
  let best = null;
  let length = Infinity;
  for (const dx of moves(boxes, controls, region, 0, 2)) {
    for (const dy of down) {
      const d = Math.hypot(dx, dy);
      if (d >= length) break;
      if (hidden(dx, dy) || !accept(dx, dy)) continue;
      best = [dx, dy];
      length = d;
    }
  }
  return best;
}

/**
 * The view with every rectangle of rects, in cm, inside region and under none
 * of the controls, both [left, top, right, bottom] in screen pixels: the
 * shortest move at the closest scale that allows one, from scale start down to
 * scale least. null if there is none. rects may be a function of the scale.
 */
export function uncover(cam, rects, region, controls, area, start = cam.k, least = MIN_ALL_SCALE) {
  const of = typeof rects === 'function' ? rects : () => rects;
  const first = of(start);
  const middle = (at) => (Math.min(...first.map((r) => r[at])) + Math.max(...first.map((r) => r[at] + r[at + 2]))) / 2;
  const [cx, cy] = [middle(0), middle(1)];
  for (let k = start; ; k = Math.max(least, k * SHRINK)) {
    // The middle of the table stays where it is while the scale changes.
    const x = cx - ((cx - cam.x) * cam.k) / k;
    const y = cy - ((cy - cam.y) * cam.k) / k;
    const boxes = of(k).map(([l, t, w, h]) => [(l - x) * k, (t - y) * k, (l + w - x) * k, (t + h - y) * k]);
    const at = ([dx, dy]) => ({ x: x - dx / k, y: y - dy / k, k });
    const enough = needed(k, area);
    const move = shortest(boxes, controls, region, (dx, dy) => shown(at([dx, dy]), area) >= enough);
    if (move) return k === cam.k && !move[0] && !move[1] ? cam : at(move);
    if (k <= least) return null;
  }
}

/**
 * The view at the scale of cam with the middle of the rectangles of body, in
 * cm, on the screen point at, or as close as the limit of the view allows, with
 * every rectangle of rects clear as for uncover(). null if there is none.
 */
export function center(cam, body, at, rects, region, controls, area) {
  const middle = (i) => (Math.min(...body.map((r) => r[i])) + Math.max(...body.map((r) => r[i] + r[i + 2]))) / 2;
  const { k } = cam;
  const near = limit({ x: middle(0) - at[0] / k, y: middle(1) - at[1] / k, k }, area);
  return uncover(near, rects, region, controls, area, k, k);
}
