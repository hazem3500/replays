import { type RefObject, useEffect, useState } from 'react';

import { createHoverThumb, type ThumbSource } from '../viewer/scrubber/thumb.ts';

/**
 * Draws one frame of the recording at `at` into `host`, with the scrubber's hover preview (a paused, masked rrweb
 * document). Returns false when it cannot draw (no events, too heavy, too slow); the still then shows its time alone.
 */
export function useStoryStill(host: RefObject<HTMLElement | null>, source: ThumbSource | undefined, at: number) {
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const element = host.current;
    if (!element || !source) return;
    const thumb = createHoverThumb(element, source);
    // why: building a second document is heavy, so stills wait until they are near the viewport.
    const seen = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        seen.disconnect();
        setDrawn(thumb.request(at));
      },
      { rootMargin: '200px' },
    );
    seen.observe(element);
    return () => {
      seen.disconnect();
      thumb.destroy();
      element.replaceChildren();
    };
  }, [host, source, at]);
  return drawn;
}
