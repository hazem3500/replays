import { type RefObject, useEffect, useRef, useState } from 'react';

import { createStill } from '../viewer/overview/layout/still.ts';
import type { ThumbSource } from '../viewer/scrubber/thumb.ts';

/** Draws the recording's frame at `time` into `host`; `ready` turns true after the first frame lands. */
export function useStill(host: RefObject<HTMLElement | null>, source: ThumbSource | undefined, time: number) {
  const [ready, setReady] = useState(false);
  const still = useRef<ReturnType<typeof createStill>>(undefined);
  useEffect(() => {
    const element = host.current;
    if (!element || !source) return;
    still.current = createStill(element, source, () => setReady(true));
    return () => {
      still.current?.destroy();
      still.current = undefined;
      setReady(false);
    };
  }, [host, source]);
  useEffect(() => {
    still.current?.show(time);
  }, [time, source]);
  return ready;
}
