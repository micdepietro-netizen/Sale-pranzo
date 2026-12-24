// The tablet view: the space the controls take, and where the plan goes so that
// none of them lies on it. The sizes are those of the stylesheets.
import { fitClear } from './camera.js';

const EDGE = 16;
const BAR_HEIGHT = 66;
/** Between two floating controls. */
const GAP = 8;
/** The legend and the chart in full, and as the strips of a small tablet. */
const FULL = { bar: 440, width: 484, height: 214 };
const COMPACT = { bar: 344, width: 290, height: 92 };
/** A strip takes the room there is under Saletta, up to this. */
const WIDEST = 440;

/**
 * The free area of a tablet of w by h pixels, the plan in it, and how wide the
 * strip over the bar may be. small: with the strips. narrow: a narrower panel.
 */
export function tabletSpace(w, h, { small, narrow }) {
  const panel = narrow ? 280 : 308;
  const area = { w, h, top: 86, right: panel + 2 * EDGE, bottom: EDGE, left: EDGE };
  const card = small ? COMPACT : FULL;
  const floor = h - EDGE - BAR_HEIGHT - GAP;
  const boxes = [
    [EDGE, floor + GAP, EDGE + card.bar, h - EDGE],
    [EDGE, floor - card.height, EDGE + card.width, floor],
  ];
  const { view, right } = fitClear(area, boxes, GAP, floor - card.height);
  const strip = Math.round(Math.min(WIDEST, Math.max(card.width, right - GAP - EDGE)));
  return { area, view, strip };
}
