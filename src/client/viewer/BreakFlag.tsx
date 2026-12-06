import { formatClock } from '../../shared/replay.ts';
import { useViewer } from './context.ts';
import { clearLinkedFocus, LINKED_WINDOW_MS, setLinkedFocus, useLinkedFocus } from './linked-focus.ts';
import type { ScrubberMark } from './scrubber-marks.ts';

import './break-flag.css';

/** Room the label needs on either side before it stops centring on the stem. */
const LABEL_HALF = 64;

/**
 * "Broke here 0:07.2": a flag standing on the seek bar at the run's first failure, worded the same on every screen.
 * The label jumps there. Its position is the first error notch's, so the two always agree. It lights while a request
 * or console line from that moment is hovered, and hovering it lights those rows back.
 */
const leave = () => clearLinkedFocus('flag');

export function BreakFlag({ mark, width, inset }: { mark: ScrubberMark | undefined; width: number; inset: number }) {
  const { errors, jumpToError } = useViewer();
  const focus = useLinkedFocus();
  const first = errors[0];
  if (!mark || !first || width <= 0) return null;
  const linked = focus !== null && focus.source !== 'flag' && Math.abs(focus.at - first.at) <= LINKED_WINDOW_MS;
  const point = () => setLinkedFocus({ at: first.at, source: 'flag' });
  const align = mark.x < LABEL_HALF ? 'start' : mark.x > width - LABEL_HALF ? 'end' : 'center';
  return (
    <div
      className="break-flag"
      data-align={align}
      data-linked={linked || undefined}
      data-testid="break-flag"
      style={{ left: `${mark.x + inset}px` }}
    >
      <button
        type="button"
        className="break-flag-label"
        onClick={() => jumpToError(first)}
        onPointerEnter={point}
        onPointerLeave={leave}
        onFocus={point}
        onBlur={leave}
      >
        <span>Broke here</span>
        <span className="break-flag-time">{formatClock(first.at)}</span>
      </button>
      <span className="break-flag-stem" aria-hidden="true" />
    </div>
  );
}
