import type { ReplaySummary } from '../../shared/replay.ts';
import { errorHeadline } from './first-error.ts';
import { MINI_WIDTH, miniTimeline } from './mini-timeline.ts';

const HEIGHT = 12;
const BAR = 4;

/**
 * A row's timeline at a glance: the scrubber's segmented bars and red error notches, drawn from the summary.
 * Decorative: the first-error line says the same in words. A run that didn't fail (a suite's passing run that logged
 * an error along the way) draws no error marks: red on the home list means the run failed.
 */
export function MiniTimeline({
  summary,
  className,
  failed = true,
}: {
  summary: Pick<ReplaySummary, 'timeline' | 'duration'>;
  className?: string;
  failed?: boolean;
}) {
  const shape = summary.timeline ? miniTimeline(summary.timeline, summary.duration) : undefined;
  if (!shape) return null;
  const top = (HEIGHT - BAR) / 2;
  const errors = failed ? shape.errors : [];
  const first = errors[0];
  return (
    <span className={className ?? 'mini-timeline'} aria-hidden="true">
      <svg width={MINI_WIDTH} height={HEIGHT} viewBox={`0 0 ${MINI_WIDTH} ${HEIGHT}`} preserveAspectRatio="none">
        {shape.bars.map((bar) => (
          <rect key={bar.left} className="mini-bar" x={bar.left} y={top} width={bar.width} height={BAR} rx={BAR / 2} />
        ))}
        {errors.slice(1).map((error) => (
          <rect key={error.at} className="mini-error" x={error.x - 1} y={0} width={2} height={HEIGHT} rx={1} />
        ))}
      </svg>
      {/* why: the first mark is a box, not an SVG shape, so opening the row can morph it into the viewer's Broke here flag. */}
      {first ? <span className="mini-break" style={{ left: `${(first.x / MINI_WIDTH) * 100}%` }} /> : null}
    </span>
  );
}

/** The step the replay first broke on, as words for the row ("step 9 of 13"); empty without steps or errors. */
export function firstErrorStep(summary: Pick<ReplaySummary, 'timeline' | 'duration'>) {
  const shape = summary.timeline ? miniTimeline(summary.timeline, summary.duration) : undefined;
  return shape?.firstErrorStep ? `step ${shape.firstErrorStep} of ${shape.steps}` : '';
}

/**
 * The replay's first error on one mono line, status first for a request. Narrow rows, which drop the timeline column,
 * draw the mini timeline here instead of the step words.
 */
export function FirstErrorLine({ summary }: { summary: Pick<ReplaySummary, 'firstError' | 'timeline' | 'duration'> }) {
  if (!summary.firstError) return null;
  const step = firstErrorStep(summary);
  return (
    <p className="feed-error" title={summary.firstError.message}>
      <code className="feed-error-text">{errorHeadline(summary.firstError)}</code>
      {step ? <span className="feed-error-step">{step}</span> : null}
      <MiniTimeline summary={summary} className="mini-timeline feed-error-mini" />
    </p>
  );
}
