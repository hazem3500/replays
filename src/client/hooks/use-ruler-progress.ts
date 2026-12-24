import { type RefObject, useLayoutEffect } from 'react';

import type { Playback } from '../player.ts';

/**
 * Writes where the playhead is on a ruler `span` ms long (0 to 1) to `--now` on the element, outside React. The ruler
 * is the comparison's shared one when the player has it, so the line keeps moving while this recording waits or has ended.
 */
export function useRulerProgress(target: RefObject<HTMLElement | null>, player: Playback | undefined, span: number) {
  useLayoutEffect(() => {
    const element = target.current;
    if (!element || !player) return;
    const write = () => {
      const now = player.sharedNow?.() ?? player.getTime();
      element.style.setProperty('--now', String(Math.min(1, Math.max(0, now / Math.max(1, span)))));
    };
    write();
    return player.subscribeTime(write);
  }, [player, target, span]);
}
