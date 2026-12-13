import { useLayoutEffect, type RefObject } from 'react';

interface DividerPosition {
  shown: number;
  dragging: boolean;
}

interface DividerSprings {
  y: { stop: () => void; set: (value: number, instant?: boolean) => void };
}

/**
 * Puts the now line on its row boundary at once, for playback, seeks and a drag's release alike.
 * invariant: the line never glides. Between two boundaries lies a row's text, so any in-between frame would cross it.
 */
export function useNowDividerPositionMotion(
  drag: RefObject<unknown>,
  springs: RefObject<DividerSprings | undefined>,
  { shown, dragging }: DividerPosition,
) {
  useLayoutEffect(() => {
    const position = springs.current?.y;
    // why: the drag owns the line while it lasts; its release lands on the snapped row.
    if (drag.current || dragging || !position) return;
    position.stop();
    position.set(shown, true);
  }, [drag, springs, shown, dragging]);
  return () => springs.current?.y.stop();
}
