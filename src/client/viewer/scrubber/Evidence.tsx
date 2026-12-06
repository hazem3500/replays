import { isFailedRequest, type ReplayNetworkEntry } from '../../../shared/replay.ts';
import { binCount, errorTicks, evidenceText, histogramBars, networkLoad } from './evidence.ts';

/** The histogram's tallest bar; the band is this plus the baseline and a pixel each side for the error ticks. */
const BAR_HEIGHT = 6;
const BAND_HEIGHT = BAR_HEIGHT + 3;

/**
 * The band under the bars, on the same x scale as the track: requests in flight as a small histogram on a hairline
 * baseline (the failed share of a bar in red), and each error as a firm red tick through it. Hidden from assistive
 * tech; a line of text gives its counts and the inspector lists the same requests and errors.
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
  const load = network ? networkLoad(network, duration, binCount(width)) : undefined;
  const bars = load ? histogramBars(load.load, load.failed, width, BAR_HEIGHT) : [];
  const ticks = errorTimes ? errorTicks(errorTimes, duration, width) : [];
  const failedCount = network ? network.filter(isFailedRequest).length : 0;
  return (
    <>
      <span className="visually-hidden" data-testid="scrubber-evidence-text">
        {evidenceText(errorTimes?.length ?? 0, failedCount)}
      </span>
      <svg className="scrubber-evidence" width={width} height={BAND_HEIGHT} viewBox={`0 0 ${width} ${BAND_HEIGHT}`} aria-hidden="true">
        {bars.length ? <rect className="scrubber-evidence-baseline" x={0} y={BAR_HEIGHT + 1} width={width} height={1} /> : null}
        {bars.map((bar) => (
          <g key={bar.x}>
            <rect
              className="scrubber-evidence-bar"
              x={bar.x}
              y={BAR_HEIGHT + 1 - bar.height}
              width={bar.width}
              height={bar.height}
              rx={0.5}
            />
            {bar.failedHeight ? (
              <rect
                className="scrubber-evidence-failed"
                x={bar.x}
                y={BAR_HEIGHT + 1 - bar.height}
                width={bar.width}
                height={bar.failedHeight}
                rx={0.5}
              />
            ) : null}
          </g>
        ))}
        {ticks.map((tick) => (
          <rect
            key={tick.x}
            className="scrubber-evidence-tick"
            data-count={tick.count}
            x={Math.max(0, Math.min(width - 2, tick.x - 1))}
            y={0}
            width={2}
            height={BAND_HEIGHT}
            rx={1}
          />
        ))}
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
