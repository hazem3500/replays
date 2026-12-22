import { useSyncExternalStore } from 'react';

import type { Playback } from '../player.ts';

/**
 * Subscribes to several recordings' playheads at once (a comparison's, each on its own clock). `select` gets the
 * times in the players' order and must return a primitive, so the component re-renders only when that value changes.
 */
export function usePlayheads<T extends string | number | boolean | undefined>(
  players: readonly Playback[],
  select: (times: readonly number[]) => T,
): T {
  const subscribe = (notify: () => void) => {
    const stops = players.map((player) => player.subscribeTime(notify));
    return () => {
      for (const stop of stops) stop();
    };
  };
  return useSyncExternalStore(subscribe, () => select(players.map((player) => player.getTime())));
}
