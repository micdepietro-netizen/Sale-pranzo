// Edge refraction for floating controls. Only Chromium can use an SVG filter as
// a backdrop filter; elsewhere the blur of glass.css stays.
import { useLayoutEffect, useRef } from 'preact/hooks';

const SVG = 'http://www.w3.org/2000/svg';
/** Width of the refracting edge and strength of the displacement, in pixels. */
const EDGE = 16;
const SCALE = 44;

/** Filters in use, shared by the elements of the same size, radius and blur. */
const filters = new Map();
let defs = null;
let count = 0;

const chromium = /Chrome\//.test(navigator.userAgent);
const reducedTransparency = matchMedia('(prefers-reduced-transparency: reduce)');

/** Red and green say how far each pixel looks sideways: inwards, near the edge. */
function displacementMap(w, h, r) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const context = canvas.getContext('2d');
  const image = context.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = Math.abs(x - w / 2 + 0.5) - (w / 2 - r);
      const dy = Math.abs(y - h / 2 + 0.5) - (h / 2 - r);
      const ax = Math.max(dx, 0);
      const ay = Math.max(dy, 0);
      const l = Math.hypot(ax, ay);
      const distance = r - l - (dx < 0 && dy < 0 ? Math.max(dx, dy) : 0);
      const nx = l > 0 ? ax / l : +(dx > dy);
      const ny = l > 0 ? ay / l : +(dx <= dy);
      const m = Math.max(0, 1 - Math.max(distance, 0) / EDGE) ** 2;
      const at = (y * w + x) * 4;
      image.data[at] = 128 - Math.sign(x - w / 2) * nx * m * 127;
      image.data[at + 1] = 128 - Math.sign(y - h / 2) * ny * m * 127;
      image.data[at + 2] = 128;
      image.data[at + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL();
}

function element(name, attributes, parent) {
  const e = document.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attributes)) e.setAttribute(k, v);
  parent.appendChild(e);
  return e;
}

function acquire(key, w, h, r, blur) {
  let entry = filters.get(key);
  if (!entry) {
    defs ??= element('svg', { class: 'glass-filters', 'aria-hidden': 'true' }, document.body);
    const id = 'glass-' + ++count;
    const box = { x: 0, y: 0, width: w, height: h };
    const node = element(
      'filter',
      { id, ...box, filterUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' },
      defs,
    );
    element('feImage', { href: displacementMap(w, h, r), ...box, result: 'map' }, node);
    element('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: blur, result: 'blurred' }, node);
    element(
      'feDisplacementMap',
      { in: 'blurred', in2: 'map', scale: SCALE, xChannelSelector: 'R', yChannelSelector: 'G' },
      node,
    );
    filters.set(key, (entry = { id, node, users: 0 }));
  }
  entry.users++;
  return entry.id;
}

function release(key) {
  const entry = filters.get(key);
  if (entry && !--entry.users) {
    entry.node.remove();
    filters.delete(key);
  }
}

/** Gives the element the filter of its size while it lives; returns the release. */
function refract(el) {
  if (!chromium) return undefined;
  let key = null;
  const drop = () => {
    release(key);
    key = null;
    el.style.backdropFilter = '';
  };
  const apply = () => {
    if (reducedTransparency.matches) return drop();
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    if (!w || !h) return; // not shown: keep the last one
    const r = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius), w / 2, h / 2);
    const blur = el.classList.contains('sheet') ? 14 : 5;
    const next = `${w} ${h} ${r} ${blur}`;
    if (next === key) return;
    el.style.backdropFilter = `url(#${acquire(next, w, h, r, blur)}) saturate(1.7)`;
    release(key);
    key = next;
  };
  const observer = new ResizeObserver(apply);
  observer.observe(el, { box: 'border-box' });
  reducedTransparency.addEventListener('change', apply);
  return () => {
    observer.disconnect();
    reducedTransparency.removeEventListener('change', apply);
    drop();
  };
}

/** Ref for a floating element with the class "glass". */
export function useGlass() {
  const ref = useRef(null);
  useLayoutEffect(() => refract(ref.current), []);
  return ref;
}
