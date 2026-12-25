// The focus of a page over its section: in when it opens, back when it closes.
import { useLayoutEffect } from 'preact/hooks';

/** page: ref of the page; start: ref of what takes the focus. */
export function usePageFocus(page, start) {
  useLayoutEffect(() => {
    const opener = document.activeElement;
    // Found again by coming back to its section: the focus stays on the bar.
    if (!opener.closest('[role="tab"]')) start.current.focus({ preventScroll: true });
    return () => {
      const active = document.activeElement;
      // A touch on the bar, or on the list beside, has moved it already.
      if (active !== document.body && !page.current.contains(active)) return;
      // Once the page is gone: what it covers is hidden until then.
      queueMicrotask(() => document.activeElement === document.body && opener.focus({ preventScroll: true }));
    };
  }, []);
}
