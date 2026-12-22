import { type RefObject, useLayoutEffect, useState } from 'react';

export interface ElementSize {
  width: number;
  height: number;
}

const UNMEASURED: ElementSize = { width: 0, height: 0 };

/** The element's content box, whole px, read before paint and on every resize; zeros until it has been measured. */
export function useElementSize(element: RefObject<HTMLElement | null>): ElementSize {
  const [size, setSize] = useState(UNMEASURED);
  useLayoutEffect(() => {
    const target = element.current;
    if (!target) return;
    const read = () => {
      const next = {
        width: Math.round(target.clientWidth),
        height: Math.round(target.clientHeight),
      };
      setSize((current) => (current.width === next.width && current.height === next.height ? current : next));
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(target);
    return () => observer.disconnect();
  }, [element]);
  return size;
}
