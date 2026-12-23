// Widths of the labels on the plan, measured with the font of the page.
import { signal } from '@preact/signals';

/** Grows when the font arrives: what was measured before is measured again. */
export const fontLoaded = signal(0);

// The optical size of the font makes small sizes the widest.
const SIZE = 14;
const SPACING = -0.012;
const cache = new Map();
let canvas;

document.fonts
  .load(`500 ${SIZE}px Inter`)
  .then(() => document.fonts.ready)
  .then(() => {
    cache.clear();
    fontLoaded.value++;
  });

/** Width of the text in ems. */
export function textWidth(text, weight) {
  const key = weight + text;
  let width = cache.get(key);
  if (width === undefined) {
    canvas ??= document.createElement('canvas').getContext('2d');
    canvas.font = `${weight} ${SIZE}px Inter, system-ui, sans-serif`;
    // Digits are tabular on the page, as wide as a zero; a canvas cannot say so.
    width = canvas.measureText(text.replace(/\d/g, '0')).width / SIZE + SPACING * text.length;
    cache.set(key, width);
  }
  return width;
}
