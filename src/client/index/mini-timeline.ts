import type { ReplayTimelineSummary } from '../../shared/replay.ts';
import { barBox, notchX, scrubberSegments } from '../viewer/scrubber-marks.ts';

/** The row's timeline size (px): the scrubber's bars at a glance. */
export const MINI_WIDTH = 120;
const MINI_GAP = 2;
const MINI_MIN_PX = 3;
const MINI_MAX_BARS = 12;

export interface MiniTimelineShape {
  bars: Array<{ left: number; width: number }>;
  errors: Array<{ at: number; x: number; count: number }>;
  /** 1-based step of the first error, when the replay had steps. */
  firstErrorStep: number | undefined;
  steps: number;
}

/**
 * The scrubber's segmented bars and error notches for a summary's timeline, scaled to `width`.
 * invariant: same geometry as the viewer's scrubber (scrubberSegments, barBox, notchX), so a row's error mark sits
 * on the bar of the step where it happened.
 */
export function miniTimeline(timeline: ReplayTimelineSummary, duration: number, width = MINI_WIDTH): MiniTimelineShape | undefined {
  if (duration <= 0) return undefined;
  const steps = timeline.steps.map((at) => ({ at, label: '' }));
  const segments = scrubberSegments(steps, duration, width, MINI_MIN_PX, MINI_MAX_BARS, MINI_GAP);
  const bars = segments.map((segment, index) => barBox(segment, index, segments.length, duration, width, MINI_GAP));
  const errors = timeline.errors.map((error) => ({
    at: error.at,
    x: notchX((Math.min(duration, Math.max(0, error.at)) / duration) * width, bars, 1),
    count: error.count,
  }));
  const first = timeline.errors[0];
  const before = first ? timeline.steps.filter((at) => at <= first.at).length : 0;
  return { bars, errors, firstErrorStep: first && timeline.steps.length ? Math.max(1, before) : undefined, steps: timeline.steps.length };
}
