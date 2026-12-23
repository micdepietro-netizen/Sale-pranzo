// Less and more around a value, named by less and more. Without onLess or
// onMore that side is at its limit: the button ignores the press but stays
// enabled, so it keeps the keyboard focus. children replace the text on screen, which is then only announced.
// With repeat a button kept pressed goes on, and onRelease tells when it stops.
import { useEffect, useRef } from 'preact/hooks';
import { Icon } from './Icon.jsx';

const DELAY = 400;
const EVERY = 100;

function useRepeat(handlers) {
  const latest = useRef(handlers);
  latest.current = handlers;
  const timer = useRef(0);
  const repeated = useRef(false);
  const stop = useRef(() => {
    clearTimeout(timer.current);
    removeEventListener('pointerup', stop.current);
    removeEventListener('pointercancel', stop.current);
    if (repeated.current) latest.current.onRelease?.();
  });
  useEffect(() => stop.current, []);
  return (side) => ({
    onPointerDown: (event) => {
      repeated.current = false;
      if (event.button !== 0) return;
      const again = () => {
        const step = latest.current[side];
        if (!step) return stop.current();
        repeated.current = true;
        step();
        timer.current = setTimeout(again, EVERY);
      };
      timer.current = setTimeout(again, DELAY);
      // On the window, as the pointer may be released elsewhere.
      addEventListener('pointerup', stop.current);
      addEventListener('pointercancel', stop.current);
    },
    onPointerLeave: () => stop.current(),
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
