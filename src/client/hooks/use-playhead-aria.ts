import { type RefObject, useLayoutEffect } from 'react';

import { formatClock } from '../../shared/replay.ts';
import type { Playback } from '../playback/types.ts';

/**
 * Keeps a slider's `aria-valuenow` (milliseconds) and `aria-valuetext` ("0:05") on the playhead's time without
 * rendering the component per tick.
 */
export function usePlayheadAria(handle: RefObject<HTMLElement | null>, player: Pick<Playback, 'getTime' | 'subscribeTime'>) {
  useLayoutEffect(() => {
    const write = () => {
      const time = Math.round(player.getTime());
      handle.current?.setAttribute('aria-valuenow', String(time));
      handle.current?.setAttribute('aria-valuetext', formatClock(time));
    };
    write();
    return player.subscribeTime(write);
  }, [handle, player]);
}
