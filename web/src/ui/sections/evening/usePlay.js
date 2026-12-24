import { useEffect, useRef, useState } from 'preact/hooks';

/**
 * Walks the time on, 5 minutes at each step, until the end or a hidden page.
 * get() is the minute on screen and set(t) changes it.
 */
export function usePlay(from, to, get, set) {
  const [playing, setPlaying] = useState(false);
  const held = useRef(false);
  const time = useRef(null);
  time.current = { get, set };
  useEffect(() => {
    if (!playing) return;
    const slow = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = setInterval(
      () => {
        if (held.current) return;
        // A minute before the start of the chart goes on from the start.
        const next = Math.min(to, Math.max(from, time.current.get() + 5));
        time.current.set(next);
        if (next >= to) setPlaying(false);
      },
      slow ? 600 : 220,
    );
    const hidden = () => document.hidden && setPlaying(false);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', hidden);
    };
  }, [playing, from, to]);
  const toggle = () => {
    if (!playing && get() >= to) set(from);
    setPlaying(!playing);
  };
  const hold = (on) => (held.current = on);
  return [playing, toggle, hold];
}
