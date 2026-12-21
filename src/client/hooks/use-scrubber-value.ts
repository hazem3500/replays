import { type RefObject, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';

import type { ReplayStep } from '../../shared/replay.ts';
import type { Playback } from '../player.ts';
import { seekText } from '../timeline.ts';

/** The bars' drawable width: the track's width less the range thumb's half-width inset on each side. */
export function useTrackWidth(element: RefObject<HTMLElement | null>, inset: number) {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const target = element.current;
    if (!target) return;
    const observer = new ResizeObserver(() => setWidth(Math.max(0, target.clientWidth - inset * 2)));
    observer.observe(target);
    return () => observer.disconnect();
  }, [element, inset]);
  return width;
}

/**
 * The seek range's ref, value and text, which assistive tech reads ("Step 3 of 9, Type the email, 0:05.6 of 0:12.0").
 * why: they follow pauses and explicit seeks, not the playback clock, so a slider the keyboard sits on is not announced
 * on every frame while the replay plays.
 */
export function useSeekValue(player: Playback, steps: readonly ReplayStep[], errorAt: number | undefined) {
  // why: Compare keeps the same player when focus or layout changes the timeline.
  const duration = useSyncExternalStore(player.subscribeState, () => player.duration);
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    const sync = () => {
      const element = input.current;
      if (!element) return;
      const time = player.getTime();
      element.value = String(time);
      element.setAttribute('aria-valuetext', seekText(steps, time, duration, errorAt));
    };
    sync();
    const offSeek = player.subscribeSeek(sync);
    const offState = player.subscribeState(sync);
    return () => {
      offSeek();
      offState();
    };
  }, [player, steps, errorAt, duration]);
  return { input, duration };
}
