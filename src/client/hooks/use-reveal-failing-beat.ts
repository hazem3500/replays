import { useEffect, type RefObject } from 'react';

/**
 * Scrolls the story's beat list so the failing beat sits in view when the story opens, without moving the page
 * (scrollIntoView would scroll every ancestor).
 */
export function useRevealFailingBeat(scroller: RefObject<HTMLElement | null>, failingAt: number | undefined) {
  useEffect(() => {
    const box = scroller.current;
    const beat = box?.querySelector<HTMLElement>('[data-failing]');
    if (!box || !beat || failingAt === undefined) return;
    const boxRect = box.getBoundingClientRect();
    const beatRect = beat.getBoundingClientRect();
    const offset = beatRect.top - boxRect.top + box.scrollTop;
    const centred = offset - Math.max(0, (box.clientHeight - beatRect.height) / 2);
    box.scrollTo({ top: Math.max(0, Math.min(offset, centred)), behavior: 'instant' });
  }, [scroller, failingAt]);
}
