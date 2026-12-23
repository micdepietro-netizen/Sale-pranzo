// A phone sheet follows a finger that drags its top down, and closes past a
// third of its height or with a flick. A flick back up puts it back.
import { useLayoutEffect, useRef } from 'preact/hooks';
import { wide } from '../view.js';

/** Movement before a touch is a drag, not a tap. */
const SLOP = 8;
/** A flick: at least this fast, in px for each ms, over the last RECENT ms. */
const FLICK = 0.5;
const RECENT = 100;
/** The most a sheet gives when dragged up. */
const STRETCH = 24;
/** As long as the transition of .panel. */
const SLIDE = 200;

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Listeners for the part of the sheet that is dragged. off() says that it must
 * stay where it is; close() closes it once it has been dragged away.
 */
export function useSheetDrag(sheet, off, close) {
  const last = useRef({});
  last.current = { off, close };
  const gesture = useRef(null);
  // The last touch was a drag, so it must not end in a tap.
  const dragged = useRef(false);

  const drop = () => {
    gesture.current?.remove();
    gesture.current = null;
  };
  const rest = () => {
    drop();
    sheet.current.style.transition = '';
    sheet.current.style.transform = '';
  };
  useLayoutEffect(() => drop, []);
  useLayoutEffect(() => {
    if (last.current.off() && gesture.current) rest();
  });

  /** Listens on the window until drop(). */
  const listen = (listeners) => {
    for (const [type, listener] of listeners) addEventListener(type, listener, true);
    return () => {
      for (const [type, listener] of listeners) removeEventListener(type, listener, true);
    };
  };

  const slide = () => {
    drop();
    const finish = () => {
      drop();
      last.current.close();
    };
    if (reduced()) return finish();
    const panel = sheet.current;
    panel.style.transition = '';
    panel.style.transform = `translateY(${panel.parentElement.clientHeight - panel.offsetTop}px)`;
    const timer = setTimeout(finish, SLIDE);
    // Another touch does not wait for the end of the slide.
    const unlisten = listen([['pointerdown', finish]]);
    gesture.current = {
      remove() {
        clearTimeout(timer);
        unlisten();
      },
    };
  };

  const onPointerDown = (down) => {
    dragged.current = false;
    if (gesture.current || last.current.off() || !down.isPrimary || down.pointerType === 'mouse') return;
    // The X is pressed, and a name being edited keeps its finger.
    if (down.target.closest('button, input:focus')) return;
    const panel = sheet.current;
    const id = down.pointerId;
    const trail = [{ t: down.timeStamp, y: down.clientY }];
    let moving = false;

    const move = (e) => {
      if (e.pointerId !== id) return;
      const dx = e.clientX - down.clientX;
      const dy = e.clientY - down.clientY;
      if (!moving) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < SLOP) return;
        if (Math.abs(dx) > Math.abs(dy)) return drop();
        moving = dragged.current = true;
        // What is under the finger may be drawn again meanwhile.
        panel.setPointerCapture(id);
        panel.style.transition = 'none';
      }
      trail.push({ t: e.timeStamp, y: e.clientY });
      const y = dy > 0 ? dy : -STRETCH * (1 - Math.exp(dy / (4 * STRETCH)));
      panel.style.transform = `translateY(${y}px)`;
    };
    const up = (e) => {
      if (e.pointerId !== id) return;
      if (!moving) return drop();
      trail.push({ t: e.timeStamp, y: e.clientY });
      const from = trail.find((p) => p.t >= e.timeStamp - RECENT);
      const speed = (e.clientY - from.y) / Math.max(e.timeStamp - from.t, 16);
      const dy = e.clientY - down.clientY;
      const far = dy > panel.offsetHeight / 3;
      if (speed > -FLICK && (far || (dy > SLOP && speed > FLICK))) slide();
      else rest();
    };
    const cancel = (e) => {
      if (e.pointerId === id) rest();
    };
    // A second finger puts the sheet back, and does nothing else.
    const other = (e) => {
      if (e.pointerId === id) return;
      if (moving) e.stopPropagation();
      rest();
    };
    gesture.current = {
      remove: listen([
        ['pointerdown', other],
        ['pointermove', move],
        ['pointerup', up],
        ['pointercancel', cancel],
      ]),
    };
  };

  // Left to itself, the browser takes a quick drag for a fling, and then
  // swallows the next tap.
  const onTouchMove = (e) => {
    if (!wide.peek() && !e.target.closest('input:focus')) e.preventDefault();
  };
  const onTouchEnd = (e) => {
    if (dragged.current) e.preventDefault();
  };

  return { onPointerDown, onTouchMove, onTouchEnd };
}
