import { useEffect, type RefObject } from 'react';

/**
 * Scrolls the story's beat list so the failing beat sits fully in view when the story opens, without moving the page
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
    // why: a centred beat leaves half of the row above it cut off under the headline; when it doesn't fit with room
    // to spare, start the list at the failing beat so no row is sliced.
    const centred = offset - (box.clientHeight - beatRect.height) / 2;
    const top = box.clientHeight - beatRect.height > 96 ? centred : offset - 8;
    box.scrollTo({ top: Math.max(0, top), behavior: 'instant' });
  }, [scroller, failingAt]);
}
