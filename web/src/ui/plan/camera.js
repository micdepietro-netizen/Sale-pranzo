// What part of the plan is on screen. A camera is the plan centimeters at the
// top left of the screen and the pixels per centimeter.
import { ROOMS } from '../../plan/rooms.js';

const WALL = 25;
const MARGIN = 4;
const MAX_SCALE = 1.6;

/** Outer walls of the given rooms: [left, top, right, bottom]. */
const walls = (rooms) => [
  Math.min(...rooms.map((r) => r.x)) - WALL,
  Math.min(...rooms.map((r) => r.y)) - WALL,
  Math.max(...rooms.map((r) => r.x + r.w)) + WALL,
  Math.max(...rooms.map((r) => r.y + r.h)) + WALL,
];
const [X0, Y0, X1, Y1] = walls(ROOMS);

const free = (a) => ({ w: a.w - a.left - a.right - 2 * MARGIN, h: a.h - a.top - a.bottom - 2 * MARGIN });
const allScale = (a) => Math.min(free(a).w / (X1 - X0), free(a).h / (Y1 - Y0));

const clamp = (v, a, b) => Math.min(Math.max(v, Math.min(a, b)), Math.max(a, b));

/** Keeps the plan in reach: inside the free area when it fits, covering it when it does not. */
function within({ x, y, k }, a) {
  return {
    x: clamp(x, X0 - (a.left + MARGIN) / k, X1 - (a.w - a.right - MARGIN) / k),
    y: clamp(y, Y0 - (a.top + MARGIN) / k, Y1 - (a.h - a.bottom - MARGIN) / k),
    k,
  };
}

/**
 * The view of one room, or of them all. All rooms share the scale at which the
 * plan fills the free height.
 */
export function roomCamera(room, area) {
  const space = free(area);
  if (room === 'all') {
    const k = allScale(area);
    // A wide area keeps the plan at the top, so the corner under Saletta stays free.
    const spare = space.w > space.h ? 0 : (space.h - (Y1 - Y0) * k) / 2;
    return {
      x: (X0 + X1) / 2 - (area.left + MARGIN + space.w / 2) / k,
      y: Y0 - (area.top + MARGIN + spare) / k,
      k,
    };
  }
  const k = space.h / (Y1 - Y0);
  const [left, , right] = walls([ROOMS[room]]);
  const x = (left + right) / 2 - (area.left + MARGIN + space.w / 2) / k;
  return within({ x, y: Y0 - (area.top + MARGIN) / k, k }, area);
}

/** Zoom by factor around the screen point px, py. */
export function zoomAt(cam, px, py, factor, area) {
  const k = clamp(cam.k * factor, allScale(area), MAX_SCALE);
  return within({ x: cam.x + px / cam.k - px / k, y: cam.y + py / cam.k - py / k, k }, area);
}

/** Moves the plan by dx, dy screen pixels. */
export function pan(cam, dx, dy, area) {
  return within({ x: cam.x - dx / cam.k, y: cam.y - dy / cam.k, k: cam.k }, area);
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
