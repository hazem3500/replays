import { type RefObject, useLayoutEffect, useState } from 'react';

import { boundaryTop, readRowEdges } from '../viewer/now-boundary.ts';

/**
 * The real y of the line between reached and upcoming rows, read from the rendered rows (undefined until they are
 * there, or when that boundary is outside the rendered window). Re-read when rows resize, wrap or scroll into view.
 */
export function useRowBoundary(scroller: RefObject<HTMLElement | null>, reached: number, total: number) {
  const [top, setTop] = useState<number | undefined>();
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const read = () => {
      const next = boundaryTop(readRowEdges(element), reached);
      // why: sub-pixel noise would re-render the list on every observer tick.
      setTop((current) => (current !== undefined && next !== undefined && Math.abs(current - next) <= 0.5 ? current : next));
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(element);
    for (const child of element.children) observer.observe(child);
    element.addEventListener('scroll', read, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener('scroll', read);
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- why: `total` re-reads when rows arrive or leave.
  }, [scroller, reached, total]);
  return top;
}
