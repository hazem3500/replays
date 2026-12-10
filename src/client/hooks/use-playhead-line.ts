import { type RefObject, useEffect } from 'react';

import type { Playback } from '../playback/types.ts';

/**
 * Keeps `--playhead` (0 to 1) on `element` in step with the player, written straight to the style so a chart's or a
 * track's playhead line moves every frame without re-rendering the block.
 */
export function usePlayheadLine(element: RefObject<HTMLElement | SVGElement | null>, player: Playback) {
  useEffect(() => {
    const write = () => {
      const fraction = player.duration > 0 ? Math.min(1, Math.max(0, player.getTime() / player.duration)) : 0;
      element.current?.style.setProperty('--playhead', fraction.toFixed(4));
    };
    write();
    return player.subscribeTime(write);
  }, [element, player]);
}
