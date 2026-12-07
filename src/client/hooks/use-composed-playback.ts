import { useEffect, useLayoutEffect, useState } from 'react';

import { NO_EFFECTS, type PlaybackEffects } from '../../shared/effects.ts';
import type { ReplayBundle } from '../../shared/replay.ts';
import { ReplayController, type Playback } from '../playback/index.ts';

/** The controller this hook built itself; none while the caller supplies its own, which a video replay may need. */
interface OwnedPlayback {
  bundle: ReplayBundle;
  playback: ReplayController | undefined;
}

/** Owns a default controller across renders; an external playback remains the caller's responsibility. */
export function useComposedPlayback(
  bundle: ReplayBundle,
  external: Playback | undefined,
  effects: PlaybackEffects | undefined,
  video?: string,
): Playback {
  const options = { ...(effects ? { effects } : {}), ...(video ? { video } : {}) };
  const ownedFor = (): OwnedPlayback => ({ bundle, playback: external ? undefined : new ReplayController(bundle, options) });
  const [owned, setOwned] = useState(ownedFor);
  const isCurrent = external !== undefined || (owned.bundle === bundle && owned.playback !== undefined);
  const next = isCurrent ? owned : ownedFor();
  if (next !== owned) setOwned(next);
  const playback = external ?? next.playback;
  // invariant: `next` holds a controller whenever the caller gives none.
  if (!playback) throw new Error('the composed playback has no controller');
  useLayoutEffect(() => {
    if (!external) {
      playback.setEffects(effects ?? NO_EFFECTS);
      return;
    }
    if (effects === undefined) return;
    const baseline = playback.getEffects();
    playback.setEffects(effects);
    return () => playback.setEffects(baseline);
  }, [effects, external, playback]);
  useEffect(
    () => () => {
      if (!external) playback.pause();
    },
    [external, playback],
  );
  return playback;
}

/** Keeps the context identity unchanged until its recording or controller changes, including uncompiled consumers. */
export function useReplayCompositionValue(bundle: ReplayBundle, playback: Playback) {
  const [value, setValue] = useState({ bundle, playback });
  if (value.bundle !== bundle || value.playback !== playback) {
    const next = { bundle, playback };
    setValue(next);
    return next;
  }
  return value;
}
