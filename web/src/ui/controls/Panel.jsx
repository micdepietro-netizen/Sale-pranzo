// The panel of a touched item: a bottom sheet on a phone, a side panel on a tablet.
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { wide } from '../view.js';
import { useGlass } from './glass.js';
import { Glued } from './Glued.jsx';
import { Icon } from './Icon.jsx';
import { useSheetDrag } from './sheetDrag.js';
import { useSheetMotion } from './sheetMotion.js';

/**
 * focus: a new truthy value moves the focus into the panel, which gives it back
 * when it closes; fallback() is where to, if the element that had it is gone.
 * heading replaces the title on screen, which still names the panel.
 * lowered leaves only the header on screen. onCover gets the height taken from
 * the bottom of the parent, 0 when the panel goes. docked is a part of the
 * screen rather than a dialog, and cannot be closed. On a phone a drag down of
 * the handle or the heading closes it too.
 * On a tablet full takes the whole height, foot stays at its bottom and beside
 * stands in the middle of the screen at its left.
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
  docked,
  full,
  foot,
  beside,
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
    // The opener may say who it is, as turning inert takes the focus from it.
    if (!glass.current.contains(active)) opener.current = focus.opener ?? active;
    const first = close.current ?? glass.current.querySelector('fieldset button:not([tabindex="-1"])');
    first.focus({ preventScroll: true });
  }, [focus]);

  useLayoutEffect(() => {
    const panel = glass.current;
    return () => {
      const to = opener.current;
      const active = document.activeElement;
      // Give the focus back only if it was still inside the panel, or nowhere.
      if (!to || (active !== document.body && !panel.contains(active))) return;
      // After the drawing is updated, which may move the table in the page.
      const give = () => (to.isConnected ? to : last.current.fallback?.())?.focus({ preventScroll: true });
      // What opened a sheet may still be inert until it is drawn again.
      queueMicrotask(() => (to.closest('[inert]') ? setTimeout(give) : give()));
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

  useSheetMotion(glass, '.sheet.panel');

  const drag = useSheetDrag(
    glass,
    () => docked || lowered || wide.peek(),
    () => {
      // As a tap on the X does: the field being written loses the focus first.
      close.current.focus({ preventScroll: true, focusVisible: false });
      close.current.click();
    },
  );

  const onKeyDown = (event) => {
    if (docked || event.key !== 'Escape') return;
    event.preventDefault();
    onClose();
  };

  return (
    <div
      class={`glass sheet panel${lowered ? ' lowered' : ''}${full ? ' full' : ''}`}
      role={docked ? 'region' : 'dialog'}
      aria-label={title}
      ref={glass}
      onKeyDown={onKeyDown}
    >
      {beside && (
        // A tap around the drawing does nothing, and leaves the focus where it is.
        <div class="panel-beside" inert={disabled} onMouseDown={(e) => e.preventDefault()}>
          {beside}
        </div>
      )}
      <div class="panel-grip" {...drag}>
        <div class="panel-handle" aria-hidden="true" />
        <header class="panel-head" ref={head}>
          {badge}
          <div class="panel-title">
            {heading ?? <h2>{title}</h2>}
            {subtitle && <p>{typeof subtitle === 'string' ? <Glued text={subtitle} /> : subtitle}</p>}
          </div>
          {!docked && (
            <button type="button" class="round" aria-label="Chiudi" onClick={onClose} ref={close}>
              <Icon name="x" />
            </button>
          )}
        </header>
      </div>
      {/* A fieldset does not scroll well, so it sits inside the scrolled box. */}
      <div class="panel-body">
        <fieldset disabled={disabled}>{children}</fieldset>
      </div>
      {foot && (
        <fieldset class="panel-foot" disabled={disabled}>
          {foot}
        </fieldset>
      )}
    </div>
  );
}
