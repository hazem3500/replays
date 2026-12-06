import { useEffect } from 'react';

import type { Playback } from '../player.ts';

/** How long after the failure the cause stays outlined. */
const AFTER_FAILURE_MS = 2000;

/**
 * Outlines the element the failing step acted on (in danger) while the playhead is between the landing and shortly
 * after the failure; clears it once outside that span so step hover keeps its own outline.
 */
export function useFailureTarget(
  player: Pick<Playback, 'getTime' | 'subscribeTime' | 'subscribeSeek' | 'subscribeViewport' | 'highlightTarget' | 'clearTarget'>,
  target: { selector: string; at: number; from: number; failureAt: number } | undefined,
) {
  const selector = target?.selector;
  const at = target?.at ?? 0;
  const from = target?.from ?? 0;
  const failureAt = target?.failureAt ?? 0;
  useEffect(() => {
    if (!selector) return;
    let shown = false;
    const sync = () => {
      const time = player.getTime();
      const inside = time >= from && time <= failureAt + AFTER_FAILURE_MS;
      if (inside) player.highlightTarget(selector, at, 'danger');
      else if (shown) player.clearTarget();
      shown = inside;
    };
    sync();
    // why: the replay document is built after mount, while paused; time does not tick then, but the viewport and seek events do.
    const offs = [player.subscribeTime(sync), player.subscribeSeek(sync), player.subscribeViewport(sync)];
    const frame = requestAnimationFrame(sync);
    return () => {
      cancelAnimationFrame(frame);
      for (const off of offs) off();
      if (shown) player.clearTarget();
    };
  }, [player, selector, at, from, failureAt]);
}
