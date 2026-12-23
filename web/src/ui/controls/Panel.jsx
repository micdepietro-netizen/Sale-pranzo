// The panel of a touched item: a bottom sheet on a phone, a side panel on a tablet.
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { useGlass } from './glass.js';
import { Icon } from './Icon.jsx';

/**
 * focus: a new truthy value moves the focus into the panel, which gives it back
 * when it closes; fallback() is where to, if the element that had it is gone.
 * heading replaces the title on screen, which still names the panel.
 * lowered leaves only the header on screen. onCover gets the height taken from
 * the bottom of the parent, 0 when the panel goes.
 */
export function Panel({
  title,
  heading,
  subtitle,
  badge,
  onClose,
  focus,
  fallback,
  lowered,
  onCover,
  disabled,
  children,
}) {
  const glass = useGlass();
  const head = useRef(null);
  const close = useRef(null);
  const opener = useRef(null);
  const last = useRef({});
  last.current = { onCover, fallback };

  useEffect(() => {
    if (!focus) return;
    const active = document.activeElement;
    if (!glass.current.contains(active)) opener.current = active;
    close.current.focus({ preventScroll: true });
  }, [focus]);

  useLayoutEffect(() => {
    const panel = glass.current;
    return () => {
      const to = opener.current;
      const active = document.activeElement;
      // Give the focus back only if it was still inside the panel, or nowhere.
      if (!to || (active !== document.body && !panel.contains(active))) return;
      // After the drawing is updated, which may move the table in the page.
      queueMicrotask(() => (to.isConnected ? to : last.current.fallback?.())?.focus({ preventScroll: true }));
    };
  }, []);

  useLayoutEffect(() => {
    const panel = glass.current;
    const parent = panel.parentElement;
    // Layout sizes, which the transform of a lowered sheet does not change.
    const measure = () => {
      const covered = parent.clientHeight - panel.offsetTop;
      const header = head.current.offsetTop + head.current.offsetHeight;
      panel.style.setProperty('--drop', `${Math.max(0, covered - header - 10)}px`);
      last.current.onCover?.(covered);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    observer.observe(head.current);
    observer.observe(parent);
    return () => {
      observer.disconnect();
      last.current.onCover?.(0);
    };
  }, []);

  const onKeyDown = (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    onClose();
  };

  return (
    <div
      class={lowered ? 'glass sheet panel lowered' : 'glass sheet panel'}
      role="dialog"
      aria-label={title}
      ref={glass}
      onKeyDown={onKeyDown}
    >
      <div class="panel-handle" aria-hidden="true" />
      <header class="panel-head" ref={head}>
        {badge}
        <div class="panel-title">
          {heading ?? <h2>{title}</h2>}
          {subtitle && <p>{subtitle}</p>}
        </div>
        <button type="button" class="round" aria-label="Chiudi" onClick={onClose} ref={close}>
          <Icon name="x" />
        </button>
      </header>
      {/* A fieldset does not scroll well, so it sits inside the scrolled box. */}
      <div class="panel-body">
        <fieldset disabled={disabled}>{children}</fieldset>
      </div>
    </div>
  );
}
