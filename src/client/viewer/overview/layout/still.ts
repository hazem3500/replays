import { Replayer } from 'rrweb';

import { withDottedMasks } from '../../../../shared/mask-display.ts';
import { renderOffset, snapshotGroups } from '../../../../shared/snapshots.ts';
import { withoutForeignMediaEvents } from '../../../playback/media-events.ts';
import { rrwebEvents } from '../../../playback/rrweb-wire.ts';
import type { ThumbSource } from '../../scrubber/thumb.ts';

/** Recordings heavier than this get no stills; the card keeps its text and time instead. */
const MAX_EVENTS = 20_000;

/**
 * A paused, masked frame of the recording, scaled to fill its host's width: the same second rrweb document the scrubber
 * preview uses, drawn at one moment. `show` redraws on the next animation frame with the latest time asked for.
 */
export function createStill(host: HTMLElement, source: ThumbSource, onReady: () => void) {
  const { events, meta } = source;
  if (events.length === 0 || events.length > MAX_EVENTS) return undefined;
  let replayer: Replayer;
  try {
    replayer = new Replayer(rrwebEvents(withoutForeignMediaEvents(withDottedMasks(events))), {
      root: host,
      skipInactive: false,
      mouseTail: false,
      showWarning: false,
      triggerFocus: false,
      UNSAFE_replayCanvas: false,
    });
  } catch {
    return undefined;
  }
  let size = { width: meta.viewport.width, height: meta.viewport.height };
  const fit = () => {
    const scale = host.clientWidth / Math.max(1, size.width);
    replayer.wrapper.style.transform = `scale(${scale})`;
  };
  replayer.wrapper.style.transformOrigin = '0 0';
  replayer.on('resize', (dimension) => {
    if (typeof dimension !== 'object' || dimension === null || !('width' in dimension) || !('height' in dimension)) return;
    const { width, height } = dimension;
    if (typeof width === 'number' && typeof height === 'number' && width > 0 && height > 0) size = { width, height };
    fit();
  });
  const observer = new ResizeObserver(fit);
  observer.observe(host);
  const groups = snapshotGroups(events, source.network);
  let frame = 0;
  let wanted = -1;
  let shown = -1;
  let ready = false;
  const draw = () => {
    frame = 0;
    if (wanted === shown) return;
    shown = wanted;
    replayer.pause(renderOffset(groups, wanted));
    fit();
    if (!ready) {
      ready = true;
      onReady();
    }
  };
  return {
    show(time: number) {
      wanted = Math.max(0, Math.round(time));
      if (!frame) frame = requestAnimationFrame(draw);
    },
    destroy() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      replayer.destroy();
    },
  };
}
