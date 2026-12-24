// Less and more around a value, named by less and more. Without onLess or
// onMore that side is at its limit: the button ignores the press but stays
// enabled, so it keeps the keyboard focus. children replace the text on screen, which is then only announced.
// With repeat a button kept pressed goes on, and onRelease tells when it stops.
// Only one button repeats at a time, whatever the number of fingers.
import { useEffect, useRef } from 'preact/hooks';
import { Icon } from './Icon.jsx';

const DELAY = 400;
const EVERY = 90;

/** Stops the button held now, if any. */
let release = () => {};

function useRepeat(handlers) {
  const latest = useRef(handlers);
  latest.current = handlers;
  const repeated = useRef(false);
  const held = useRef(null);
  useEffect(() => () => held.current?.(), []);
  return (side) => ({
    onPointerDown: (event) => {
      release();
      repeated.current = false;
      if (event.button !== 0) return;
      const { pointerId } = event;
      let timer = 0;
      const stop = () => {
        if (held.current !== stop) return;
        held.current = null;
        clearTimeout(timer);
        removeEventListener('pointerup', lifted);
        removeEventListener('pointercancel', lifted);
        removeEventListener('blur', stop);
        document.removeEventListener('visibilitychange', stop);
        if (repeated.current) latest.current.onRelease?.();
      };
      const lifted = (e) => e.pointerId === pointerId && stop();
      const again = () => {
        const step = latest.current[side];
        if (!step) return stop();
        repeated.current = true;
        step();
        timer = setTimeout(again, EVERY);
      };
      timer = setTimeout(again, DELAY);
      held.current = release = stop;
      stop.lifted = lifted;
      // On the window, as the pointer may be released elsewhere.
      addEventListener('pointerup', lifted);
      addEventListener('pointercancel', lifted);
      addEventListener('blur', stop);
      document.addEventListener('visibilitychange', stop);
    },
    onPointerLeave: (event) => held.current?.lifted(event),
    // A long touch would open the menu of the browser.
    onContextMenu: (event) => event.preventDefault(),
    onClick: (event) => {
      // The click that ends a long press is not one more step.
      if (!(repeated.current && event.detail)) latest.current[side]?.();
      repeated.current = false;
    },
  });
}

export function Stepper({ label, text, less, more, onLess, onMore, repeat, onRelease, children }) {
  const held = useRepeat({ onLess, onMore, onRelease });
  const button = (side, name, icon, onClick) => (
    <button
      type="button"
      class="round"
      aria-label={name}
      title={name}
      aria-disabled={onClick ? undefined : 'true'}
      {...(repeat ? held(side) : { onClick })}
    >
      <Icon name={icon} />
    </button>
  );
  return (
    <div class="stepper" role="group" aria-label={label}>
      {button('onLess', less, 'minus', onLess)}
      {children}
      <b class={children ? 'sr-only' : undefined} aria-live="polite">
        {text}
      </b>
      {button('onMore', more, 'plus', onMore)}
    </div>
  );
}
