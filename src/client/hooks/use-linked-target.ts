import { useEffect } from 'react';

import type { Playback } from '../player.ts';
import { causeSelector, getLinkedFocus, subscribeLinkedFocus } from '../viewer/linked-focus.ts';

/** Matches the step rail's hover intent, so a pointer passing over a list does not flash outlines on the stage. */
const LINKED_INTENT_MS = 250;

/**
 * Outlines on the stage the element behind whatever request, console line or beat is hovered elsewhere: its own
 * selector, or the step that most likely caused it. The step rail and the scrubber outline (or preview) on their own.
 */
export function useLinkedTarget(
  player: Pick<Playback, 'highlightTarget' | 'clearTarget'>,
  steps: readonly { at: number; selector?: string | undefined }[],
) {
  useEffect(() => {
    let timer = 0;
    let shown = false;
    const sync = () => {
      window.clearTimeout(timer);
      const focus = getLinkedFocus();
      const linked = focus && focus.source !== 'scrubber' && focus.source !== 'step' ? focus : null;
      const selector = linked ? (linked.selector ?? causeSelector(steps, linked.at)) : undefined;
      if (!linked || !selector) {
        if (shown) player.clearTarget();
        shown = false;
        return;
      }
      timer = window.setTimeout(() => {
        player.highlightTarget(selector, linked.at);
        shown = true;
      }, LINKED_INTENT_MS);
    };
    const off = subscribeLinkedFocus(sync);
    return () => {
      off();
      window.clearTimeout(timer);
      if (shown) player.clearTarget();
    };
  }, [player, steps]);
}
