import { type RefObject, useEffect } from 'react';

/** Scrolls `scroller` just enough to show its `[data-current]` child whenever `key` (the current index, -1 for none) changes; nothing moves while it is already visible. */
export function useKeepInView(scroller: RefObject<HTMLElement | null>, key: number) {
  useEffect(() => {
    const box = scroller.current;
    const current = box?.querySelector<HTMLElement>('[data-current]');
    // why: the first beat is the story's start; the summary above it stays in view when the tab opens.
    if (key <= 0 || !box || !current) return;
    const outer = box.getBoundingClientRect();
    const inner = current.getBoundingClientRect();
    const above = inner.top - outer.top;
    const below = inner.bottom - outer.bottom;
    if (above >= 0 && below <= 0) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // why: scrolling the box itself keeps the page and the dock still, which scrollIntoView would not.
    box.scrollTo({ top: box.scrollTop + (above < 0 ? above : below), behavior: reduced ? 'auto' : 'smooth' });
  }, [scroller, key]);
}
