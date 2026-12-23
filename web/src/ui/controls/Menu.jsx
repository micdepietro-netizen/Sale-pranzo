// A small list of actions, or of choices, opened from a button.
import { useLayoutEffect, useRef } from 'preact/hooks';
import { Icon } from './Icon.jsx';

/**
 * items are {text, icon?, checked?, disabled?, onClick}; with checked the item
 * is a choice. It goes away when an item is chosen, on Escape and on a touch
 * outside it, and gives the focus back.
 */
export function Menu({ label, items, onClose }) {
  const menu = useRef(null);

  useLayoutEffect(() => {
    const element = menu.current;
    const opener = document.activeElement;
    const first = element.querySelector('[aria-checked="true"]') ?? element.querySelector('button:not(:disabled)');
    first?.focus({ preventScroll: true });
    return () => {
      const active = document.activeElement;
      if (active === document.body || element.contains(active)) opener?.focus({ preventScroll: true });
    };
  }, []);

  const onKeyDown = (event) => {
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      onClose();
      return;
    }
    const all = [...menu.current.querySelectorAll('button:not(:disabled)')];
    const at = all.indexOf(document.activeElement);
    const to = { ArrowUp: at - 1, ArrowDown: at + 1, Home: 0, End: all.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    all[(to + all.length) % all.length]?.focus();
  };

  return (
    <>
      <div class="menu-outside" aria-hidden="true" onClick={onClose} />
      <div class="menu" role="menu" aria-label={label} ref={menu} onKeyDown={onKeyDown}>
        {items.map(({ text, icon, checked, disabled, onClick }) => (
          <button
            key={text}
            type="button"
            role={checked === undefined ? 'menuitem' : 'menuitemradio'}
            aria-checked={checked === undefined ? undefined : String(checked)}
            disabled={disabled}
            onClick={() => {
              onClose();
              onClick();
            }}
          >
            <span>{text}</span>
            {checked && <Icon name="check" />}
            {icon && <Icon name={icon} />}
          </button>
        ))}
      </div>
    </>
  );
}
