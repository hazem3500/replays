import type { Playback } from './types.ts';

const allowed = new WeakSet<Playback>();
const listeners = new Set<() => void>();

/**
 * Sound is the person's choice: a replay's music stays silent until they press play (or the sound button) themselves.
 * The controls a person operates call this before they start playback; a replay that starts by itself (a handoff from
 * the editor, a run switch, a resumed caption) never does, so it plays without sound until they do.
 */
export function allowSound(player: Playback) {
  if (allowed.has(player)) return;
  allowed.add(player);
  for (const listener of listeners) listener();
}

export function soundAllowed(player: Playback) {
  return allowed.has(player);
}

export function subscribeSound(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Play or pause from a control the person operates themselves: their press is what lets the replay's music sound. */
export function playPauseWithSound(player: Playback) {
  allowSound(player);
  player.playPause();
}
