import { useLayoutEffect, useRef, useState } from 'preact/hooks';

/** Width and height of an element, followed while it is on screen. */
export function useBox() {
  const ref = useRef(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const element = ref.current;
    const measure = () => {
      const { clientWidth: w, clientHeight: h } = element;
      setBox((old) => (old.w === w && old.h === h ? old : { w, h }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, box];
}
