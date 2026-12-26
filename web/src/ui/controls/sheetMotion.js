// A sheet of a phone rises when it opens and falls when it closes. What falls is
// a copy, as the sheet itself is gone at once.
import { useLayoutEffect } from 'preact/hooks';
import { wide } from '../view.js';

/** As long as the two animations. */
const SLIDE = 200;

/** A sheet has just left: the one drawn with it only changes its content. */
let left = false;

function fall(sheet, kind) {
  const parent = sheet.parentElement;
  // Dragged away, it is already out of sight.
  if (!parent || sheet.style.transform || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const scrolls = (node) => [...node.querySelectorAll('.panel-body, .seats-body, .seats-rows')];
  const tops = scrolls(sheet).map((e) => e.scrollTop);
  const copy = sheet.cloneNode(true);
  queueMicrotask(() => {
    if (!parent.isConnected || parent.querySelector(`:scope > ${kind}`)) return;
    // Nothing to reach, read or find.
    copy.removeAttribute('role');
    copy.removeAttribute('aria-label');
    copy.setAttribute('aria-hidden', 'true');
    copy.inert = true;
    if (copy.tagName === 'DIALOG') copy.setAttribute('open', '');
    copy.classList.remove('rising');
    copy.classList.add('sheet-leaving');
    parent.append(copy);
    scrolls(copy).forEach((e, i) => (e.scrollTop = tops[i]));
    setTimeout(() => copy.remove(), SLIDE);
  });
}

/** kind: the selector of a sheet of its kind, which takes its place. */
export function useSheetMotion(ref, kind) {
  useLayoutEffect(() => {
    const sheet = ref.current;
    if (wide.peek()) return;
    // A copy still falling makes way.
    sheet.parentElement.querySelectorAll(':scope > .sheet-leaving').forEach((e) => e.remove());
    if (!left) {
      sheet.classList.add('rising');
      // Or it would rise again when its section is shown again.
      sheet.addEventListener('animationend', (e) => e.target === sheet && sheet.classList.remove('rising'));
    }
    return () => {
      left = true;
      queueMicrotask(() => (left = false));
      fall(sheet, kind);
    };
  }, []);
}
