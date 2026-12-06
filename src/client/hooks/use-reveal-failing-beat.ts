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
    const wanted = box.clientHeight - beatRect.height > 96 ? centred : offset - 8;
    // why: a centred list still slices whichever row lands under the headline, so start at the first whole row instead.
    const rows = [...box.querySelectorAll<HTMLElement>('.story-beat-row, .story-part-row, .story-chapter, [data-failing]')].map(
      (row) => row.getBoundingClientRect().top - boxRect.top + box.scrollTop - 4,
    );
    const limit = Math.min(wanted, box.scrollHeight - box.clientHeight);
    const floor = offset + beatRect.height - box.clientHeight;
    const whole = rows.filter((start) => start <= limit && start >= floor).at(-1);
    const top = wanted <= 0 ? 0 : (whole ?? rows.find((start) => start >= wanted && start <= offset) ?? wanted);
    box.scrollTo({ top: Math.max(0, top), behavior: 'instant' });
  }, [scroller, failingAt]);
}
