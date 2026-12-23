// A short message above the tools, gone by itself.
import { useEffect } from 'preact/hooks';
import { notice } from '../view.js';

/** Long sentences take longer to read. */
const shownFor = (text) => (text.length > 40 ? 8000 : 4000);

export function Notice() {
  const text = notice.value;
  useEffect(() => {
    if (!text) return undefined;
    const timer = setTimeout(() => (notice.value = ''), shownFor(text));
    return () => clearTimeout(timer);
  }, [text]);
  // Always there, so that screen readers hear the change.
  return (
    <p class="notice" role="status">
      {text && <span>{text}</span>}
    </p>
  );
}
