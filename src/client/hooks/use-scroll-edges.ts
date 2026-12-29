import { type RefObject, useLayoutEffect, useState } from 'react';

/** Which sides of a sideways scroller still have content past them: `start` when scrolled in, `end` when more lies ahead. */
export type ScrollEdges = 'none' | 'start' | 'end' | 'both';

function edgesOf(target: HTMLElement): ScrollEdges {
  const start = Math.abs(target.scrollLeft) > 1;
  const end = target.scrollWidth - target.clientWidth - Math.abs(target.scrollLeft) > 1;
  if (start && end) return 'both';
  if (start) return 'start';
  return end ? 'end' : 'none';
}

export function useScrollEdges(scroller: RefObject<HTMLElement | null>) {
  const [edges, setEdges] = useState<ScrollEdges>('none');
  useLayoutEffect(() => {
    const target = scroller.current;
    if (!target) return;
    const update = () => setEdges(edgesOf(target));
    update();
    target.addEventListener('scroll', update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(target);
    for (const child of target.children) observer.observe(child);
    return () => {
      target.removeEventListener('scroll', update);
      observer.disconnect();
    };
  }, [scroller]);
  return edges;
}
