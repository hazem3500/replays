import { formatClock } from '../../shared/replay.ts';
import { useViewer } from './context.ts';
import type { ScrubberMark } from './scrubber-marks.ts';

import './break-flag.css';

/** Room the label needs on either side before it stops centring on the stem. */
const LABEL_HALF = 64;

/**
 * "Broke here · 0:07.2": a flag standing on the seek bar at the run's first failure. The label jumps there; on a
 * phone it shortens to "Broke 0:07.2". Its position is the first error notch's, so the two always agree.
 */
export function BreakFlag({ mark, width, inset }: { mark: ScrubberMark | undefined; width: number; inset: number }) {
  const { errors, jumpToError } = useViewer();
  const first = errors[0];
  if (!mark || !first || width <= 0) return null;
  const align = mark.x < LABEL_HALF ? 'start' : mark.x > width - LABEL_HALF ? 'end' : 'center';
  return (
    <div className="break-flag" data-align={align} data-testid="break-flag" style={{ left: `${mark.x + inset}px` }}>
      <button type="button" className="break-flag-label" onClick={() => jumpToError(first)}>
        <span>Broke</span>
        <span className="break-flag-here">here</span>
        <span className="break-flag-dot" aria-hidden="true">
          ·
        </span>
        <span>{formatClock(first.at)}</span>
      </button>
      <span className="break-flag-stem" aria-hidden="true" />
    </div>
  );
}
