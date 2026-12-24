// The view of the plan, keeping apart what the person chose from what the app
// did. A view is {x, y, k}, as in camera.js.
//
// home is the view the person has chosen, null for the chosen room. at is where
// the view is while it is away from home, null when it is at home. The app shows
// a table from home and goes back to it. zooms counts the scales chosen by hand
// and pans the places, so that the app can tell what happened since a table was
// touched. glide: the view was set by the app and moves there smoothly.
import { reveal } from './camera.js';

export const START = { home: null, at: null, zooms: 0, pans: 0, glide: true };

/** The view to draw; room is the one of the chosen room. */
export const viewOf = (state, room) => state.at ?? state.home ?? room;

/** A pinch or the wheel: the view they end with is the new home, whole. */
export const zoomed = (state, view) => ({ ...state, home: view, at: null, zooms: state.zooms + 1, glide: false });

/**
 * A room button or a double tap: home is the view of the room. Or home is the
 * one asked for, as when the capsule shows the tables with a problem.
 */
export const chosen = (state, home = null) => ({ ...state, home, at: null, zooms: state.zooms + 1, glide: true });

/** The middle of the free part of area, in screen pixels. */
const middleOf = (area) => [(area.left + area.w - area.right) / 2, (area.top + area.h - area.bottom) / 2];

/** view at scale k, with the same point of the plan at the screen point px, py. */
const scaledAt = (view, k, [px, py]) => ({ x: view.x + px / view.k - px / k, y: view.y + py / view.k - py / k, k });

/**
 * One finger has moved the view to view. The place is the person's, the scale
 * is not: home keeps its own, with the same point of the plan in the middle of
 * the free part of area.
 */
export function panned(state, view, area, room) {
  const { k } = state.home ?? room;
  const next = { ...state, pans: state.pans + 1, glide: false };
  if (view.k === k) return { ...next, home: view, at: null };
  return { ...next, home: scaledAt(view, k, middleOf(area)), at: view };
}

/** The app moves the view to show something; home stays. */
export const shownAt = (state, view, glide = true) => ({ ...state, at: view, glide });

/** A touch stops a glide where it is; home stays. */
export const stopped = (state, view) => ({ ...state, at: view, glide: false });

/** Back to home: a sheet is closed, or the window has changed its size. */
export const atHome = (state) => ({ ...state, at: null, glide: true });

/**
 * The fingers that stopped a glide are lifted. stop: going, the state the glide
 * was going to, and at, the one it was stopped in. view is what is on screen,
 * area and room as for panned(), table the box in cm of a table just dropped,
 * or null. A finger that did nothing lets the glide go on. After a pan or a
 * drag nobody has chosen the scale on screen: the view takes the one the glide
 * was going to, around the place where the person left it, or around the
 * dropped table, which stays in sight. A scale chosen by hand stays.
 */
export function lifted(state, stop, view, { area, room, table = null }) {
  const { going, at } = stop;
  if (state === at && !table) return { ...going, glide: true };
  if (state.zooms !== at.zooms || (state.pans === at.pans && !table)) return state;
  const { k } = viewOf(going, room);
  // A glide back home ends at home, which the pan has moved.
  if (!table && !going.at) return atHome(state);
  if (view.k === k) return state;
  if (!table) return shownAt(state, scaledAt(view, k, middleOf(area)));
  const [x, y, w, h] = table;
  const point = [(x + w / 2 - view.x) * view.k, (y + h / 2 - view.y) * view.k];
  return shownAt(state, reveal(scaledAt(view, k, point), table, area));
}
