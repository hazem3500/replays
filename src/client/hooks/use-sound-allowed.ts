import { useSyncExternalStore } from 'react';

import { soundAllowed, subscribeSound } from '../playback/sound-consent.ts';
import type { Playback } from '../playback/types.ts';

/** Whether the person has started this replay themselves, so its music may sound (playback/sound-consent.ts). */
export function useSoundAllowed(player: Playback) {
  return useSyncExternalStore(
    subscribeSound,
    () => soundAllowed(player),
    () => false,
  );
}
