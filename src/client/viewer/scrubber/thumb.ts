import { Replayer } from 'rrweb';

import type { ReplayBundle } from '../../../shared/replay.ts';
import { withDottedMasks } from '../../../shared/mask-display.ts';
import { renderOffset, snapshotGroups } from '../../../shared/snapshots.ts';
import { withoutForeignMediaEvents } from '../../playback/media-events.ts';
import { rrwebEvents } from '../../playback/rrweb-wire.ts';

/** The preview's width in the bubble (px); its height follows the recorded viewport. */
export const THUMB_WIDTH = 168;
/** A preview that takes longer than this to draw (ms) is a miss; two misses and the bubble keeps to its label. */
const FRAME_BUDGET_MS = 12;
const MISSES_ALLOWED = 2;
/** Recordings heavier than this never get a hover preview: building a second document would cost more than it shows. */
const MAX_EVENTS = 20_000;

/**
 * The scrubber's hover preview: a second, paused rrweb document of the same (masked) events, built on first use and
 * drawn at most once per animation frame. It stays only while it draws inside the frame budget; past that the bubble
 * falls back to the step's name.
 */
export type ThumbSource = Pick<ReplayBundle, 'events' | 'network'> & { meta: Pick<ReplayBundle['meta'], 'viewport'> };

export function createHoverThumb(element: HTMLElement, source: ThumbSource) {
  const host = element;
  const { events, meta } = source;
  const viewport = meta.viewport;
  let groups: ReturnType<typeof snapshotGroups> | undefined;
  let replayer: Replayer | undefined;
  let off = events.length === 0 || events.length > MAX_EVENTS;
  let misses = 0;
  let drawnOnce = false;
  let frame = 0;
  let wanted = -1;
  const fit = (width: number, height: number) => {
    const scale = THUMB_WIDTH / Math.max(1, width);
    host.style.height = `${Math.round(height * scale)}px`;
    const wrapper = replayer?.wrapper;
    if (wrapper) wrapper.style.transform = `scale(${scale})`;
  };
  const build = () => {
    if (replayer || off) return replayer;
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
      off = true;
      return;
    }
    replayer.wrapper.style.transformOrigin = '0 0';
    replayer.on('resize', (dimension) => {
      if (typeof dimension !== 'object' || dimension === null || !('width' in dimension) || !('height' in dimension)) return;
      const { width, height } = dimension;
      if (typeof width === 'number' && typeof height === 'number' && width > 0 && height > 0) fit(width, height);
    });
    fit(viewport.width, viewport.height);
    return replayer;
  };
  const drawFrame = () => {
    frame = 0;
    const target = build();
    if (!target || wanted < 0) return;
    const started = performance.now();
    groups ??= snapshotGroups(events, source.network);
    target.pause(renderOffset(groups, wanted));
    const cost = performance.now() - started;
    // why: the first draw builds the whole document; only later seeks say whether hovering can keep up.
    if (drawnOnce && cost > FRAME_BUDGET_MS && ++misses >= MISSES_ALLOWED) off = true;
    drawnOnce = true;
  };
  return {
    /** False once the preview gave up (too heavy, too slow, or nothing to draw). */
    get available() {
      return !off;
    },
    /** Asks for the moment at `time`; the draw lands on the next frame, with the latest time asked for. */
    request(time: number) {
      if (off) return false;
      wanted = time;
      if (!frame) frame = requestAnimationFrame(drawFrame);
      return true;
    },
    destroy() {
      cancelAnimationFrame(frame);
      replayer?.destroy();
      replayer = undefined;
    },
  };
}

export type HoverThumb = ReturnType<typeof createHoverThumb>;
