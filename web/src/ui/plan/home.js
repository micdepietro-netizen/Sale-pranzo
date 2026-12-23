// The view of the plan, keeping apart what the person chose from what the app
// did. A view is {x, y, k}, as in camera.js.
//
// home is the view the person has chosen, null for the chosen room. at is where
// the view is while it is away from home, null when it is at home. The app shows
// a table from home and goes back to it. zooms counts the scales chosen by hand
// and pans the places, so that the app can tell what happened since a table was
// touched. glide: the view was set by the app and moves there smoothly.

export const START = { home: null, at: null, zooms: 0, pans: 0, glide: true };

/** The view to draw; room is the one of the chosen room. */
export const viewOf = (state, room) => state.at ?? state.home ?? room;

/** A pinch or the wheel: the view they end with is the new home, whole. */
export const zoomed = (state, view) => ({ ...state, home: view, at: null, zooms: state.zooms + 1, glide: false });

/** A room button or a double tap: home is the view of the room. */
export const chosen = (state) => ({ ...state, home: null, at: null, zooms: state.zooms + 1, glide: true });

/**
 * One finger has moved the view to view. The place is the person's, the scale
 * is not: home keeps its own, with the same point of the plan in the middle of
 * the free part of area.
 */
export function panned(state, view, area, room) {
  const { k } = state.home ?? room;
  const next = { ...state, pans: state.pans + 1, glide: false };
  if (view.k === k) return { ...next, home: view, at: null };
  const across = (area.left + area.w - area.right) / 2;
  const down = (area.top + area.h - area.bottom) / 2;
  const home = { x: view.x + across / view.k - across / k, y: view.y + down / view.k - down / k, k };
  return { ...next, home, at: view };
}

/** The app moves the view to show something; home stays. */
export const shownAt = (state, view, glide = true) => ({ ...state, at: view, glide });

/** A touch stops a glide where it is; home stays. */
export const stopped = (state, view) => ({ ...state, at: view, glide: false });

/** Back to home: a sheet is closed, or the window has changed its size. */
export const atHome = (state) => ({ ...state, at: null, glide: true });
