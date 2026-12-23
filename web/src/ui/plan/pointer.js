// Touches, mouse and keys on the plan: pan, zoom, select, drag, add, free zones.
import { signal } from '@preact/signals';
import { addAt, addZone, change, deleteSelected, deleteZone, drop, moveTo, rotate, select } from '../actions/tables.js';
import { ctx } from '../context.js';
import { snap5 } from '../dom.js';
import { busy, camera, mode } from '../view.js';
import { pan, zoomAt } from './camera.js';

/** The free zone being drawn, [x, y, w, h], or null. */
export const draft = signal(null);

/** Under this many pixels a press is a tap, not a movement. */
const SLOP = { mouse: 3, touch: 6 };
const DOUBLE_MS = 350;
const DOUBLE_PX = 30;

/**
 * Listens on the drawing. current() gives the camera on screen and the area it
 * is in. Returns the function that stops listening.
 */
export function bindPlan(svg, current) {
  const pointers = new Map();
  let gesture = null;
  let lastTap = null;
  let frame = 0;

  const local = (e) => {
    const box = svg.getBoundingClientRect();
    return [e.clientX - box.left, e.clientY - box.top];
  };
  /** Screen point of the drawing to plan centimeters. */
  const onPlan = ([px, py]) => {
    const { x, y, k } = current().camera;
    return [x + px / k, y + py / k];
  };
  const snapped = (p) => onPlan(p).map(snap5);
  const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const focus = (element) => element.focus({ preventScroll: true, focusVisible: false });

  /** Moves the dragged table under the pointer. */
  const follow = () => {
    frame = 0;
    const g = gesture;
    // Another change may have replaced the tables under the drag.
    if (g?.kind !== 'drag' || ctx.S.tables[g.i] !== g.table) return;
    const [x, y] = onPlan(g.at);
    moveTo(g.i, snap5(x - g.grab[0]), snap5(y - g.grab[1]));
  };

  const finishDrag = () => {
    cancelAnimationFrame(frame);
    if (!gesture.moved || busy.peek() || ctx.S.tables[gesture.i] !== gesture.table) return;
    follow();
    drop(gesture.table, gesture.from, gesture.before);
  };

  /** The center and the spread of the two fingers. */
  const pinch = () => {
    const [a, b] = [...pointers.values()];
    return { center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], spread: Math.max(distance(a, b), 1) };
  };

  function down(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    const at = local(e);
    pointers.set(e.pointerId, at);
    svg.setPointerCapture(e.pointerId);
    if (pointers.size === 2) {
      // The drag ends where it is, a zone half drawn is given up.
      if (gesture?.kind === 'drag') finishDrag();
      draft.value = null;
      lastTap = null;
      gesture = { kind: 'pinch', ...pinch() };
      return;
    }
    if (pointers.size > 2) return;

    const slop = e.pointerType === 'mouse' ? SLOP.mouse : SLOP.touch;
    const base = { start: at, last: at, at, slop, moved: false };
    const table = e.target.closest('[data-table]');
    const zone = e.target.closest('[data-zone]');
    if (mode.peek() === 'zone' && !busy.peek()) {
      focus(svg);
      gesture = { ...base, kind: 'zone', from: snapped(at), erase: zone && !table ? +zone.dataset.zone : null };
      return;
    }
    if (!table) {
      focus(svg);
      gesture = { ...base, kind: 'pan', empty: true };
      return;
    }
    const i = +table.dataset.index;
    // A finger drags only a table touched before, so that panning stays easy.
    const drags = !busy.peek() && (e.pointerType === 'mouse' || ctx.sel === i);
    focus(table);
    select(i);
    if (!drags) {
      gesture = { ...base, kind: 'pan' };
      return;
    }
    const t = ctx.S.tables[i];
    const [x, y] = onPlan(at);
    gesture = {
      ...base,
      kind: 'drag',
      i,
      table: t,
      from: [t.x, t.y],
      grab: [x - t.x, y - t.y],
      before: JSON.stringify(ctx.S.tables),
    };
  }

  function move(e) {
    if (!pointers.has(e.pointerId) || !gesture) return;
    const at = local(e);
    pointers.set(e.pointerId, at);
    const { area } = current();
    if (gesture.kind === 'pinch') {
      if (pointers.size < 2) return;
      const { center, spread } = pinch();
      const zoomed = zoomAt(current().camera, ...gesture.center, spread / gesture.spread, area);
      camera.value = pan(zoomed, center[0] - gesture.center[0], center[1] - gesture.center[1], area);
      Object.assign(gesture, { center, spread });
      return;
    }
    gesture.at = at;
    if (!gesture.moved && distance(at, gesture.start) < gesture.slop) return;
    gesture.moved = true;
    if (gesture.kind === 'pan') {
      camera.value = pan(current().camera, at[0] - gesture.last[0], at[1] - gesture.last[1], area);
      gesture.last = at;
    } else if (gesture.kind === 'drag') {
      frame ||= requestAnimationFrame(follow);
    } else if (gesture.erase === null) {
      const [x0, y0] = gesture.from;
      const [x, y] = snapped(at);
      draft.value = [Math.min(x, x0), Math.min(y, y0), Math.abs(x - x0), Math.abs(y - y0)];
    }
  }

  function tap(e, at) {
    if (mode.peek() === 'add') {
      addAt(...onPlan(at));
      return;
    }
    if (lastTap && e.timeStamp - lastTap.time < DOUBLE_MS && distance(at, lastTap.at) < DOUBLE_PX) {
      // Back to the chosen room.
      camera.value = null;
      lastTap = null;
      return;
    }
    lastTap = { time: e.timeStamp, at };
    select(-1);
  }

  /** The pointer is lifted, or the system took it. */
  function end(e) {
    // A touch also loses the capture it had on the element first pressed.
    if (e.type === 'lostpointercapture' && e.target !== svg) return;
    if (!pointers.delete(e.pointerId) || !gesture) return;
    const cancelled = e.type !== 'pointerup';
    if (gesture.kind === 'pinch') {
      // The finger that stays goes on panning.
      const [rest] = pointers.values();
      if (pointers.size === 1) gesture = { kind: 'pan', last: rest, at: rest, start: rest, slop: 0, moved: true };
      else if (pointers.size > 1) Object.assign(gesture, pinch());
      else gesture = null;
      return;
    }
    if (pointers.size) return;
    if (gesture.kind === 'drag') {
      finishDrag();
    } else if (gesture.kind === 'zone') {
      const drawn = draft.peek();
      draft.value = null;
      if (gesture.erase !== null) {
        if (!cancelled) deleteZone(gesture.erase);
      } else if (drawn) addZone(drawn);
    } else if (gesture.empty && !gesture.moved && !cancelled) {
      tap(e, gesture.at);
    }
    gesture = null;
  }

  function wheel(e) {
    e.preventDefault();
    const { area } = current();
    // Lines, in the browsers that count them.
    const delta = e.deltaY * (e.deltaMode === 1 ? 30 : 1);
    camera.value = zoomAt(current().camera, ...local(e), Math.exp(-delta * 0.0015), area);
  }

  function key(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const table = e.target.closest('[data-table]');
    if (table && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      select(+table.dataset.index);
      return;
    }
    if (ctx.sel < 0) return;
    const step = e.shiftKey ? 25 : 5;
    const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (by) {
      change((t) => {
        t.x += by[0];
        t.y += by[1];
      });
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      deleteSelected();
      // The focus was on the table that is gone.
      focus(svg);
    } else if (e.key === 'r' || e.key === 'R') rotate();
    else if (e.key === 'Escape') select(-1);
    else return;
    e.preventDefault();
  }

  const listeners = {
    pointerdown: down,
    pointermove: move,
    pointerup: end,
    pointercancel: end,
    lostpointercapture: end,
    keydown: key,
    wheel,
  };
  for (const [type, listener] of Object.entries(listeners)) svg.addEventListener(type, listener, { passive: false });
  return () => {
    cancelAnimationFrame(frame);
    draft.value = null;
    for (const [type, listener] of Object.entries(listeners)) svg.removeEventListener(type, listener);
  };
}
