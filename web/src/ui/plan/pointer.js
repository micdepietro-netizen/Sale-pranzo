// Touches, mouse and keys on the plan: pan, zoom, select, drag, add, free zones.
import { signal } from '@preact/signals';
import { standOf } from '../../evening/stand.js';
import { ROOMS } from '../../plan/rooms.js';
import {
  addAt,
  addZone,
  change,
  deleteSelected,
  deleteZone,
  drop,
  moveTo,
  openCard,
  rotate,
  select,
} from '../actions/tables.js';
import { ctx } from '../context.js';
import { snap5 } from '../dom.js';
import { holdMinute } from '../moment.js';
import { busy, camera, mode, panel, wide } from '../view.js';
import { pan, zoomAt } from './camera.js';
import { chosen, lifted, panned, stopped, zoomed } from './home.js';

/** The free zone being drawn, [x, y, w, h], or null. */
export const draft = signal(null);
/** null, 'held' while a table is pressed, 'drag' once it moves. */
export const press = signal(null);
// A drag alone holds the minute, from before the table first moves.
let dragging = false;
press.subscribe((now) => {
  if (dragging === (now === 'drag')) return;
  dragging = !dragging;
  holdMinute(dragging);
});

let taken = [];
/**
 * The records of the dragged table, as they were when it was taken: none unless
 * a drag is on. Another device may since have sent new copies, with the same ids.
 */
export const dragged = () => (press.peek() === 'drag' ? taken : []);

/** Under this many pixels a press is a tap, not a movement. */
const SLOP = { mouse: 3, touch: 6 };
const DOUBLE_MS = 350;
const DOUBLE_PX = 30;

/**
 * Listens on the drawing. current() gives the camera on screen, the area it is
 * in and, for Pianta, the camera of the chosen room. With still the drawing only
 * pans and zooms, keeping its view in the given signal instead of the one of
 * Pianta. A still drawing with onTap also says which table is touched, -1 for
 * the empty plan, and with keys true that the keys did it. Returns the function
 * that stops listening.
 */
export function bindPlan(svg, current, { still = false, view = camera, onTap } = {}) {
  const pointers = new Map();
  let gesture = null;
  let lastTap = null;
  let frame = 0;
  // A glide a touch has stopped: the view it was going to, and where it is.
  let interrupted = null;

  // Where the view goes after a gesture. Pianta keeps apart what the person
  // chose from what the app did (home.js); a still drawing has only its view.
  const keep = still
    ? {
        zoomed: (to) => (view.value = to),
        panned: (to) => (view.value = to),
        chosen: () => (view.value = null),
      }
    : {
        zoomed: (to) => (view.value = zoomed(view.peek(), to)),
        panned: (to, area, room) => (view.value = panned(view.peek(), to, area, room)),
        chosen: () => (view.value = chosen(view.peek())),
      };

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

  /** Stops a glide of the view where it is. */
  const stop = () => {
    // Only Pianta keeps where a stopped glide leaves the view.
    if (still) return;
    const glide = svg
      .getAnimations?.({ subtree: true })
      .find((a) => a.transitionProperty === 'transform' && a.effect.target.parentNode === svg);
    if (!glide) return;
    const going = camera.peek();
    // scale(k) translate(-x, -y)
    const { a: k, e, f } = new DOMMatrix(getComputedStyle(glide.effect.target).transform);
    camera.value = stopped(going, { x: -e / k, y: -f / k, k });
    interrupted = { going, at: camera.peek() };
  };

  /**
   * Where the dragged table is now. Another device may have moved it in the
   * list, or sent a new copy of it with the same id; -1 when it is gone.
   */
  const locate = (g) => {
    let i = ctx.S.tables.indexOf(g.table);
    if (i < 0 && g.table.id) i = ctx.S.tables.findIndex((t) => t.id === g.table.id);
    if (i >= 0) g.table = ctx.S.tables[i];
    return i;
  };

  /** Moves the dragged table under the pointer. */
  const follow = () => {
    frame = 0;
    const g = gesture;
    if (g?.kind !== 'drag') return;
    const i = locate(g);
    if (i < 0) {
      // Still held only if the finger is on the drawing.
      press.value = pointers.size ? 'held' : null;
      gesture = { kind: 'none' };
      return;
    }
    const [x, y] = onPlan(g.at);
    moveTo(i, snap5(x - g.grab[0]), snap5(y - g.grab[1]), g.members);
  };

  const finishDrag = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    if (!gesture.moved || busy.peek()) return;
    follow();
    if (gesture.kind === 'drag') drop(gesture.table, gesture.from, gesture.members);
  };

  /** The fingers are gone after done: see what becomes of a glide they stopped. */
  const settle = (done) => {
    const stop = interrupted;
    interrupted = null;
    if (!stop) return;
    const i = done.kind === 'drag' && done.moved ? locate(done) : -1;
    const table = i < 0 ? null : ctx.A.g[i].bb;
    const { camera: view, area, room } = current();
    camera.value = lifted(camera.peek(), stop, view, { area, room, table });
  };

  /** The center and the spread of the two fingers. */
  const pinch = () => {
    const [a, b] = [...pointers.values()];
    return { center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], spread: Math.max(distance(a, b), 1) };
  };

  function down(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    stop();
    const at = local(e);
    pointers.set(e.pointerId, at);
    svg.setPointerCapture(e.pointerId);
    if (pointers.size === 2) {
      // The drag ends where it is, a zone half drawn is given up. It is no drag
      // any more when the move is calculated, so that it is sent and recorded.
      if (gesture?.kind === 'drag') {
        if (press.peek()) press.value = 'held';
        finishDrag();
      }
      draft.value = null;
      lastTap = null;
      if (press.peek()) press.value = 'held';
      gesture = { kind: 'pinch', ...pinch() };
      return;
    }
    if (pointers.size > 2) return;

    const slop = e.pointerType === 'mouse' ? SLOP.mouse : SLOP.touch;
    const base = { start: at, last: at, at, slop, moved: false };
    const table = !still && e.target.closest('[data-table]');
    const zone = e.target.closest('[data-zone]');
    if (!still && mode.peek() === 'zone' && !busy.peek()) {
      focus(svg);
      gesture = { ...base, kind: 'zone', from: snapped(at), erase: zone && !table ? +zone.dataset.zone : null };
      return;
    }
    if (!table) {
      focus(svg);
      const on = still && e.target.closest('[data-table]');
      gesture = { ...base, kind: 'pan', empty: true, on: on ? +on.dataset.index : null };
      return;
    }
    const i = +table.dataset.index;
    const t = ctx.S.tables[i];
    // A finger drags only a table marked before, so that panning stays easy.
    const drags = !busy.peek() && (e.pointerType === 'mouse' || ctx.sel === i);
    focus(table);
    press.value = 'held';
    // Marked only once the press proves a tap or a drag: see finish() and move().
    if (!drags) {
      gesture = { ...base, kind: 'pan', table: t };
      return;
    }
    const [x, y] = onPlan(at);
    const members = standOf(ctx.S.tables, t);
    taken = members;
    gesture = { ...base, kind: 'drag', table: t, members, from: [t.x, t.y], grab: [x - t.x, y - t.y] };
  }

  function move(e) {
    if (!pointers.has(e.pointerId) || !gesture) return;
    const at = local(e);
    pointers.set(e.pointerId, at);
    // What is left of a drag whose table is gone only waits to be lifted.
    if (gesture.kind === 'none') return;
    const { area } = current();
    if (gesture.kind === 'pinch') {
      if (pointers.size < 2) return;
      unmark();
      const { center, spread } = pinch();
      const scaled = zoomAt(current().camera, ...gesture.center, spread / gesture.spread, area);
      keep.zoomed(pan(scaled, center[0] - gesture.center[0], center[1] - gesture.center[1], area));
      Object.assign(gesture, { center, spread });
      return;
    }
    gesture.at = at;
    if (!gesture.moved && distance(at, gesture.start) < gesture.slop) return;
    const first = !gesture.moved;
    gesture.moved = true;
    if (gesture.kind === 'pan') {
      // Moving the plan takes the mark away, unless a busy page holds its table.
      if (first && !(gesture.table && gesture.table === ctx.S.tables[ctx.sel])) unmark();
      const now = current();
      keep.panned(pan(now.camera, at[0] - gesture.last[0], at[1] - gesture.last[1], area), area, now.room);
      gesture.last = at;
    } else if (gesture.kind === 'drag') {
      // A table dragged with the mouse is marked, without opening its card.
      const i = locate(gesture);
      if (i >= 0) markByHand(i);
      press.value = 'drag';
      frame ||= requestAnimationFrame(follow);
    } else if (gesture.erase === null) {
      const [x0, y0] = gesture.from;
      const [x, y] = snapped(at);
      draft.value = [Math.min(x, x0), Math.min(y, y0), Math.abs(x - x0), Math.abs(y - y0)];
    }
  }

  /**
   * Marks table i, -1 for none, by a gesture on the plan: a card it closes
   * leaves the view where it is. Under a drag the mark stays.
   */
  const markByHand = (i) => {
    if (i === ctx.sel) return;
    current().leave?.();
    select(i);
  };
  /** Every other action on the plan takes the mark away. */
  const unmark = () => {
    if (!still && press.peek() !== 'drag') markByHand(-1);
  };

  /** The sheets of the arranging options and of the checks close at a tap on the plan of a phone. */
  const shutSheets = () => {
    if (['arrange', 'checks'].includes(panel.peek()?.kind) && !wide.peek()) panel.value = null;
  };

  /**
   * True at the second of two taps close together on the same thing, a table or
   * null for the empty plan, with nothing else done in between.
   */
  function twice(e, at, table) {
    const near = lastTap && e.timeStamp - lastTap.time < DOUBLE_MS && distance(at, lastTap.at) < DOUBLE_PX;
    // Another device may send a new copy of a table, with the same id.
    const same = near && (lastTap.table === table || (!!table?.id && lastTap.table?.id === table.id));
    lastTap = same ? null : { time: e.timeStamp, at, table };
    return same;
  }

  /** A tap marks a table, a double tap opens its card. */
  function tapTable(e, g) {
    const i = locate(g);
    if (i < 0) return;
    shutSheets();
    if (twice(e, g.at, g.table)) openCard(i);
    else markByHand(i);
  }

  function tap(e, at) {
    if (!still && mode.peek() === 'add') {
      // One table at a time.
      if (addAt(...onPlan(at))) mode.value = null;
      return;
    }
    if (twice(e, at, null)) {
      // Back to the chosen room.
      keep.chosen();
      return;
    }
    if (still) {
      onTap?.(-1);
      return;
    }
    select(-1);
    shutSheets();
  }

  /** The pointer is lifted, or the system took it. */
  function end(e) {
    // A touch also loses the capture it had on the element first pressed.
    if (e.type === 'lostpointercapture' && e.target !== svg) return;
    if (!pointers.delete(e.pointerId) || !gesture) return;
    const done = gesture;
    finish(e);
    // Last, so that a tap is read on the view under the finger and a dragged
    // table is where it was dropped.
    if (!pointers.size) settle(done);
  }

  /** What the gesture comes to when a finger leaves it. */
  function finish(e) {
    const cancelled = e.type !== 'pointerup';
    if (gesture.kind === 'pinch') {
      // The finger that stays goes on panning.
      const [rest] = pointers.values();
      if (pointers.size === 1) gesture = { kind: 'pan', last: rest, at: rest, start: rest, slop: 0, moved: true };
      else if (pointers.size > 1) Object.assign(gesture, pinch());
      else gesture = null;
      if (!pointers.size) press.value = null;
      return;
    }
    if (pointers.size) return;
    press.value = null;
    const tapped = !gesture.moved && !cancelled && (gesture.empty || !!gesture.table);
    // Anything else done between two taps keeps them apart.
    if (!tapped) lastTap = null;
    if (gesture.kind === 'drag') {
      finishDrag();
      // The last step may find the table gone and hold it again.
      press.value = null;
    } else if (gesture.kind === 'zone') {
      const drawn = draft.peek();
      draft.value = null;
      if (gesture.erase !== null) {
        if (!cancelled) deleteZone(gesture.erase);
      } else if (drawn) addZone(drawn);
    } else if (gesture.empty && tapped) {
      // A table of a still drawing: two taps on it do not move the view.
      if (onTap && gesture.on !== null) {
        lastTap = null;
        onTap(gesture.on);
      } else tap(e, gesture.at);
    }
    if (gesture.table && tapped) tapTable(e, gesture);
    gesture = null;
  }

  function wheel(e) {
    e.preventDefault();
    const { area } = current();
    // Some browsers count lines or pages instead of pixels.
    const delta = e.deltaY * [1, 16, area.h][e.deltaMode];
    // A pinch on a trackpad comes as ctrl and small deltas; a wheel notch with
    // ctrl must not jump.
    const factor = e.ctrlKey ? Math.exp(-Math.min(25, Math.max(-25, delta)) * 0.01) : Math.exp(-delta * 0.0015);
    lastTap = null;
    unmark();
    keep.zoomed(zoomAt(current().camera, ...local(e), factor, area));
  }

  /** Where the keys put things: the middle of the view, or else of a room. */
  const spots = () => {
    const { w, h, top, right, bottom, left } = current().area;
    const middle = onPlan([(left + w - right) / 2, (top + h - bottom) / 2]);
    const inRoom = ([x, y]) => ROOMS.some((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
    return [middle, ...ROOMS.map((r) => [r.x + r.w / 2, r.y + r.h / 2])].filter(inRoom);
  };

  /** Enter or Space on the plan does what a tap does in a mode, or a drag. */
  const put = () => {
    if (mode.peek() === 'add') {
      if (spots().some((p) => addAt(...p))) mode.value = null;
    } else {
      const [x, y] = spots()[0];
      addZone([snap5(x - 100), snap5(y - 100), 200, 200]);
    }
  };

  function key(e) {
    lastTap = null;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (still) {
      const on = e.target.closest('[data-table]');
      if (on && (e.key === 'Enter' || e.key === ' ')) onTap?.(+on.dataset.index, true);
      else if (e.key === 'Escape') onTap?.(-1);
      else return;
      e.preventDefault();
      return;
    }
    // Under the card of a tablet the plan is only looked at: Esc alone, which closes it.
    if (wide.peek() && panel.peek()?.kind === 'table') {
      if (e.key === 'Escape') {
        e.preventDefault();
        select(-1);
      }
      return;
    }
    // Nothing changes under a drag; Tab still moves the focus.
    if (gesture?.kind === 'drag') {
      if (e.key !== 'Tab') e.preventDefault();
      return;
    }
    const table = e.target.closest('[data-table]');
    const zone = e.target.closest('[data-zone]');
    const erase = ['Delete', 'Backspace'].includes(e.key) || (mode.peek() === 'zone' && ['Enter', ' '].includes(e.key));
    if (zone && erase) {
      e.preventDefault();
      deleteZone(+zone.dataset.zone);
      focus(svg);
      return;
    }
    if (e.target === svg && mode.peek() && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      put();
      return;
    }
    if (table && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      openCard(+table.dataset.index);
      // Chosen with the keys: the focus goes to its panel.
      panel.value = { ...panel.peek(), focus: {} };
      return;
    }
    if (ctx.sel < 0) return;
    // Keys change the touched table only when it, or the drawing, has the focus.
    if (e.key !== 'Escape' && e.target !== svg && !(table && +table.dataset.index === ctx.sel)) return;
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

  // A tap ends with a click on whatever is then under the finger, which may be a
  // button of the sheet the tap has just opened.
  const touchend = (e) => e.preventDefault();
  // Left to itself, the browser takes a quick drag for a fling, even with
  // touch-action none, and then swallows the next tap. Pointer events, which pan
  // and pinch, go on all the same.
  const touchmove = (e) => e.preventDefault();

  const listeners = {
    touchmove,
    touchend,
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
    press.value = null;
    for (const [type, listener] of Object.entries(listeners)) svg.removeEventListener(type, listener);
  };
}
