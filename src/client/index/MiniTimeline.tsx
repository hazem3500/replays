import type { ReplaySummary } from '../../shared/replay.ts';
import { MINI_WIDTH, miniTimeline } from './mini-timeline.ts';

const HEIGHT = 12;
const BAR = 4;

/**
 * A row's timeline at a glance: the scrubber's segmented bars and red error notches, drawn from the summary.
 * Decorative: the first-error line says the same in words.
 */
export function MiniTimeline({ summary, className }: { summary: Pick<ReplaySummary, 'timeline' | 'duration'>; className?: string }) {
  const shape = summary.timeline ? miniTimeline(summary.timeline, summary.duration) : undefined;
  if (!shape) return null;
  const top = (HEIGHT - BAR) / 2;
  return (
    <svg
      className={className ?? 'mini-timeline'}
      width={MINI_WIDTH}
      height={HEIGHT}
      viewBox={`0 0 ${MINI_WIDTH} ${HEIGHT}`}
      aria-hidden="true"
    >
      {shape.bars.map((bar) => (
        <rect key={bar.left} className="mini-bar" x={bar.left} y={top} width={bar.width} height={BAR} rx={BAR / 2} />
      ))}
      {shape.errors.map((error) => (
        <rect key={error.at} className="mini-error" x={error.x - 1} y={0} width={2} height={HEIGHT} rx={1} />
      ))}
    </svg>
  );
}

/** The step the replay first broke on, as words for the row ("step 9 of 13"); empty without steps or errors. */
export function firstErrorStep(summary: Pick<ReplaySummary, 'timeline' | 'duration'>) {
  const shape = summary.timeline ? miniTimeline(summary.timeline, summary.duration) : undefined;
  return shape?.firstErrorStep ? `step ${shape.firstErrorStep} of ${shape.steps}` : '';
}

/** The replay's first error on one mono line, in the words the console or the network used. */
export function FirstErrorLine({ summary }: { summary: Pick<ReplaySummary, 'firstError' | 'timeline' | 'duration'> }) {
  if (!summary.firstError) return null;
  const step = firstErrorStep(summary);
  return (
    <p className="feed-error" title={summary.firstError.message}>
      <code className="feed-error-text">{summary.firstError.message}</code>
      {step ? <span className="feed-error-step">{step}</span> : null}
    </p>
  );
}
