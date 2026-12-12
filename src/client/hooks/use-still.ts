import { type RefObject, useEffect } from 'react';
import { Replayer } from 'rrweb';

import { withDottedMasks } from '../../shared/mask-display.ts';
import type { ReplayBundle } from '../../shared/replay.ts';
import { renderOffset, snapshotGroups } from '../../shared/snapshots.ts';
import { withoutForeignMediaEvents } from '../playback/media-events.ts';
import { rrwebEvents } from '../playback/rrweb-wire.ts';

export type StillSource = Pick<ReplayBundle, 'events' | 'network'> & { meta: Pick<ReplayBundle['meta'], 'viewport'> };

/** Recordings heavier than this keep their stills as plain time labels; a paused document per still would cost too much. */
const MAX_EVENTS = 20_000;

/**
 * Draws the recording, paused at `time`, into `host`, scaled to the host's width: the same masked rrweb document the
 * scrubber preview uses. It is built only once the still scrolls into view and dropped on unmount.
 */
export function useStill(host: RefObject<HTMLElement | null>, source: StillSource, time: number) {
  useEffect(() => {
    const element = host.current;
    if (!element || source.events.length === 0 || source.events.length > MAX_EVENTS) return;
    let replayer: Replayer | undefined;
    const draw = () => {
      try {
        replayer = new Replayer(rrwebEvents(withoutForeignMediaEvents(withDottedMasks(source.events))), {
          root: element,
          skipInactive: false,
          mouseTail: false,
          showWarning: false,
          triggerFocus: false,
          UNSAFE_replayCanvas: false,
        });
      } catch {
        return;
      }
      const { width, height } = source.meta.viewport;
      const scale = element.clientWidth / Math.max(1, width);
      replayer.wrapper.style.transformOrigin = '0 0';
      replayer.wrapper.style.transform = `scale(${scale})`;
      element.style.aspectRatio = `${width} / ${height}`;
      replayer.pause(renderOffset(snapshotGroups(source.events, source.network), time));
      element.dataset.drawn = 'true';
    };
    const seen = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      seen.disconnect();
      draw();
    });
    seen.observe(element);
    return () => {
      seen.disconnect();
      replayer?.destroy();
    };
  }, [host, source, time]);
}
