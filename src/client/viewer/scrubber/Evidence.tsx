import { isFailedRequest, type ReplayNetworkEntry } from '../../../shared/replay.ts';
import { binCount, errorHeat, evidenceText, networkLoad, sparklinePath } from './evidence.ts';

const SPARK_HEIGHT = 6;

/**
 * The band under the bars: network traffic as a quiet sparkline (failed requests in red on top of it) and where
 * errors cluster as a red heat strip. The drawing is hidden from assistive tech; a line of text gives its counts and
 * the inspector lists the same requests and errors.
 */
export function ScrubberEvidence({
  errorTimes,
  network,
  duration,
  width,
}: {
  errorTimes: readonly number[] | undefined;
  network: readonly ReplayNetworkEntry[] | undefined;
  duration: number;
  width: number;
}) {
  if (width <= 0 || duration <= 0 || (!errorTimes && !network)) return null;
  const bins = binCount(width);
  const step = width / bins;
  const heat = errorTimes ? errorHeat(errorTimes, duration, bins) : [];
  const load = network ? networkLoad(network, duration, bins) : undefined;
  const traffic = load ? sparklinePath(load.load, width, SPARK_HEIGHT) : '';
  const failedPeak = load ? Math.max(0, ...load.load) : 0;
  const failedCount = network ? network.filter(isFailedRequest).length : 0;
  return (
    <>
      <span className="visually-hidden" data-testid="scrubber-evidence-text">
        {evidenceText(errorTimes?.length ?? 0, failedCount)}
      </span>
      <svg
        className="scrubber-evidence"
        width={width}
        height={SPARK_HEIGHT + 3}
        viewBox={`0 0 ${width} ${SPARK_HEIGHT + 3}`}
        aria-hidden="true"
      >
        {traffic ? <path className="scrubber-evidence-traffic" d={traffic} /> : null}
        {load && failedPeak > 0
          ? load.failed.map((count, index) =>
              count > 0 ? (
                <rect
                  key={`f${index}`}
                  className="scrubber-evidence-failed"
                  x={index * step}
                  y={SPARK_HEIGHT - (count / failedPeak) * SPARK_HEIGHT}
                  width={step}
                  height={(count / failedPeak) * SPARK_HEIGHT}
                />
              ) : null,
            )
          : null}
        {heat.map((value, index) =>
          value > 0 ? (
            <rect
              key={`h${index}`}
              className="scrubber-evidence-heat"
              x={index * step}
              y={SPARK_HEIGHT + 1}
              width={step}
              height={2}
              opacity={0.25 + value * 0.75}
            />
          ) : null,
        )}
      </svg>
    </>
  );
}

const HINTS: readonly { keys: readonly string[]; label: string }[] = [
  { keys: ['E'], label: 'next error' },
  { keys: ['C'], label: 'cause' },
  { keys: ['J', 'K'], label: 'step' },
  { keys: ['[', ']'], label: 'chapter' },
  { keys: ['?'], label: 'all keys' },
];

/** The keys that move around the run, under the scrubber on wide screens with a keyboard. */
export function ScrubberKeyHints() {
  return (
    <p className="scrubber-hints" aria-hidden="true">
      {HINTS.map((hint) => (
        <span key={hint.label} className="scrubber-hint">
          {hint.keys.map((key) => (
            <kbd key={key}>{key}</kbd>
          ))}
          {hint.label}
        </span>
      ))}
    </p>
  );
}
