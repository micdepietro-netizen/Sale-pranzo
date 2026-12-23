// The panel of a touched item: a bottom sheet on a phone, a side panel on a tablet.
import { useEffect, useRef } from 'preact/hooks';
import { useGlass } from './glass.js';
import { Icon } from './Icon.jsx';

export function Panel({ title, badge, onClose, children }) {
  const glass = useGlass();
  const close = useRef(null);
  useEffect(() => {
    const opener = document.activeElement;
    close.current.focus({ preventScroll: true });
    // Give the focus back only if it was still inside the panel, or nowhere.
    const panel = glass.current;
    return () => {
      const active = document.activeElement;
      if (active === document.body || panel.contains(active)) opener?.focus({ preventScroll: true });
    };
  }, [glass]);
  return (
    <div class="glass sheet panel" role="dialog" aria-label={title} ref={glass}>
      <div class="panel-handle" aria-hidden="true" />
      <header class="panel-head">
        {badge}
        <h2>{title}</h2>
        <button type="button" class="round" aria-label="Chiudi" onClick={onClose} ref={close}>
          <Icon name="x" />
        </button>
      </header>
      <div class="panel-body">{children}</div>
    </div>
  );
}
