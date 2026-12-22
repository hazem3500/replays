import { useSyncExternalStore } from 'react';

import { readStorage, removeStorage, writeStorage } from '../storage.ts';

const KEY = 'replays-music-muted';
const listeners = new Set<() => void>();

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener('storage', onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener('storage', onChange);
  };
}

const snapshot = () => readStorage(KEY) === '1';

function setMuted(muted: boolean) {
  if (muted) writeStorage(KEY, '1');
  else removeStorage(KEY);
  for (const listener of listeners) listener();
}

/** This person's mute for replay music, kept across replays and tabs: once muted, music stays off until they turn it on. */
export function useMusicMuted() {
  return [useSyncExternalStore(subscribe, snapshot, () => false), setMuted] as const;
}
