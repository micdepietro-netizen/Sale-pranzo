// What part of the plan is on screen. A camera is the plan centimeters at the
// top left of the screen and the pixels per centimeter.
import { ROOMS } from '../../plan/rooms.js';

const WALL = 25;
const MARGIN = 4;
const MAX_SCALE = 1.6;
// Under these the plan cannot be read: what does not fit is reached by panning.
const MIN_ROOM_SCALE = 0.3;
const MIN_ALL_SCALE = 0.1;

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

/** Square centimeters of building in the free area. */
function shown({ x, y, k }, a) {
  const left = x + (a.left + MARGIN) / k;
  const top = y + (a.top + MARGIN) / k;
  const { w, h } = free(a);
  return PARTS.reduce((sum, [l, t, r, b]) => {
    const across = Math.min(left + w / k, r) - Math.max(left, l);
    const down = Math.min(top + h / k, b) - Math.max(top, t);
    return sum + Math.max(0, across) * Math.max(0, down);
  }, 0);
}

/**
 * The closest view with the building on a quarter of the free area, or on as
 * much of it as the zoom allows.
 */
function inReach(cam, a) {
  const { w, h } = free(a);
  const centers = ANCHORS.map(([cx, cy]) => ({
    x: cx - (a.left + MARGIN + w / 2) / cam.k,
    y: cy - (a.top + MARGIN + h / 2) / cam.k,
    k: cam.k,
  }));
  const need = Math.min((w * h) / cam.k / cam.k / 4, Math.max(...centers.map((c) => shown(c, a)))) - 1e-6;
  if (shown(cam, a) >= need) return cam;
  let best = cam;
  let shortest = Infinity;
  for (const center of centers) {
    // One axis at a time first, so a view slides along the limit.
    for (const to of [{ ...cam, x: center.x }, { ...cam, y: center.y }, center]) {
      if (shown(to, a) < need) continue;
      const at = (f) => ({ x: cam.x + (to.x - cam.x) * f, y: cam.y + (to.y - cam.y) * f, k: cam.k });
      let low = 0;
      let high = 1;
      for (let i = 0; i < 30; i++) {
        const mid = (low + high) / 2;
        if (shown(at(mid), a) >= need) high = mid;
        else low = mid;
      }
      const found = at(high);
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
 * plan fills the free height.
 */
export function roomCamera(room, area) {
  const space = free(area);
  const left = area.left + MARGIN;
  const top = area.top + MARGIN;
  if (room === 'all') {
    const k = allScale(area);
    // A wide area keeps the plan at the top, so the corner under Saletta stays free.
    const y = space.w > space.h ? Y0 - top / k : centered(Y0, Y1, k, top, space.h);
    return { x: centered(X0, X1, k, left, space.w), y, k };
  }
  const k = Math.max(MIN_ROOM_SCALE, space.h / (Y1 - Y0));
  const [from, roomTop, to] = walls([ROOMS[room]]);
  // Every room starts at the top of the plan, unless the plan is too tall.
  const y = ((Y1 - Y0) * k <= space.h + 1 ? Y0 : roomTop) - top / k;
  return within({ x: centered(from, to, k, left, space.w), y, k }, area);
}

/** Zoom by factor around the screen point px, py. */
export function zoomAt(cam, px, py, factor, area) {
  const k = clamp(cam.k * factor, allScale(area), MAX_SCALE);
  return inReach({ x: cam.x + px / cam.k - px / k, y: cam.y + py / cam.k - py / k, k }, area);
}

/** Moves the plan by dx, dy screen pixels. */
export function pan(cam, dx, dy, area) {
  return inReach({ x: cam.x - dx / cam.k, y: cam.y - dy / cam.k, k: cam.k }, area);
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
