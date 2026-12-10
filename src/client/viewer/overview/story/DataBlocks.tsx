import type { KeyboardEvent, PointerEvent } from 'react';

import { formatClock } from '../../../../shared/replay.ts';
import type { StoryData } from '../../../../shared/story.ts';
import { seriesInfo } from '../../../../shared/story-series.ts';
import { usePlayer, usePlayhead } from '../../../player.ts';
import { useStory } from './context.ts';
import { aggregateAt, bucketed, formatValue, type SeriesPoint, seriesPoints } from './series.ts';

type Of<T extends StoryData['type']> = Extract<StoryData, { type: T }>;

const MAX_BARS = 160;
const TRACK_NAMES: Readonly<Record<string, string>> = {
  steps: 'Steps',
  'network.failed': 'Failed requests',
  'network.requests': 'Requests',
  'console.errors': 'Console errors',
  'console.warnings': 'Console warnings',
};

/** Shown instead of a chart or number when the recording did not capture the series: never a fake flat line. */
function NotRecorded({ series, label }: { series: string; label: string }) {
  const info = seriesInfo(series);
  return (
    <div className="st-data st-missing" data-testid="story-missing">
      <span className="st-data-label">{label}</span>
      <span className="st-missing-text">
        Not recorded. This run has no {info?.unit === 'fps' ? 'frame timing' : (info?.about ?? series)} data.
      </span>
    </div>
  );
}

/** Seeking by pointer or arrow keys across a strip that spans the whole recording. */
function useScrubStrip() {
  const player = usePlayer();
  const seekTo = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    player.seek(Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)) * player.duration);
  };
  return {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      event.currentTarget.setPointerCapture(event.pointerId);
      seekTo(event);
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) seekTo(event);
    },
    onKeyDown(event: KeyboardEvent<HTMLElement>) {
      const step = event.shiftKey ? 1000 : 100;
      if (event.key === 'ArrowRight') player.seek(Math.min(player.duration, player.getTime() + step));
      else if (event.key === 'ArrowLeft') player.seek(Math.max(0, player.getTime() - step));
      else return;
      event.preventDefault();
    },
  };
}

function Playhead({ duration }: { duration: number }) {
  const permille = usePlayhead((time) => Math.round((time / Math.max(1, duration)) * 1000));
  return <span className="st-playhead" aria-hidden style={{ transform: `translateX(${permille / 10}cqi)` }} />;
}

export function Counter({ block }: { block: Of<'counter'> }) {
  const { data } = useStory();
  const points = seriesPoints(block.series, block.filter, data);
  const value = usePlayhead((time) => (points ? aggregateAt(points, block.agg, time) : 0));
  if (!points) return <NotRecorded series={block.series} label={block.label} />;
  const total = block.agg === 'count' ? points.length : undefined;
  const bad = block.good === 'zero' ? value > 0 : block.good === 'nonzero' ? value === 0 : false;
  const unit = seriesInfo(block.series)?.unit;
  return (
    <div
      className="st-data st-counter"
      data-tone={bad ? 'danger' : block.good && value === total ? 'settled' : undefined}
      data-testid="story-counter"
    >
      <span className="st-data-label">{block.label}</span>
      <span className="st-counter-value" aria-live="off">
        {formatValue(value)}
        {unit && block.agg !== 'count' && block.agg !== 'rate' ? <small> {unit}</small> : null}
        {block.agg === 'rate' ? <small> /s</small> : null}
        {total !== undefined ? <small className="st-counter-total"> of {total}</small> : null}
      </span>
    </div>
  );
}

export function Chart({ block }: { block: Of<'chart'> }) {
  const { data, duration } = useStory();
  const scrub = useScrubStrip();
  const points = seriesPoints(block.series, block.filter, data);
  const bucket = Math.max(block.bucket, duration / MAX_BARS);
  const values = points ? bucketed(points, block.agg, bucket, duration) : [];
  const current = usePlayhead((time) => Math.floor(time / bucket));
  const now = usePlayhead((time) => (points ? aggregateAt(points, block.agg, time) : 0));
  if (!points) return <NotRecorded series={block.series} label={block.label} />;
  const top = Math.max(1, ...values);
  const unit = block.agg === 'rate' ? '/s' : (seriesInfo(block.series)?.unit ?? '');
  return (
    <figure className="st-data st-chart" data-testid="story-chart">
      <figcaption>
        <span className="st-data-label">{block.label}</span>
        <span className="st-chart-now">
          {formatValue(now)}
          {unit ? ` ${unit}` : ''}
        </span>
      </figcaption>
      <div
        className="st-strip"
        role="slider"
        tabIndex={0}
        aria-label={`${block.label}: drag to seek`}
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(current * bucket)}
        aria-valuetext={formatClock(current * bucket)}
        {...scrub}
      >
        <svg viewBox={`0 0 ${values.length} 100`} preserveAspectRatio="none" aria-hidden>
          {values.map((value, index) =>
            value > 0 ? (
              <rect
                // biome-ignore lint/suspicious/noArrayIndexKey: why: buckets are positions on the clock, not items.
                key={index}
                x={index + 0.12}
                width={0.76}
                y={100 - (value / top) * 92}
                height={(value / top) * 92}
                data-past={index <= current || undefined}
              />
            ) : null,
          )}
        </svg>
        <Playhead duration={duration} />
      </div>
      <div className="st-axis" aria-hidden>
        <span>0:00</span>
        <span>
          peak {formatValue(top)}
          {unit ? ` ${unit}` : ''}
        </span>
        <span>{formatClock(duration)}</span>
      </div>
    </figure>
  );
}

function TrackRow({ series, points, duration }: { series: string; points: readonly SeriesPoint[] | undefined; duration: number }) {
  const passed = usePlayhead((time) => points?.filter((point) => point.at <= time).length ?? 0);
  return (
    <span className="st-track-lane" data-series={series}>
      {points === undefined ? <span className="st-track-empty">not recorded</span> : null}
      {points?.map((point, index) => (
        <i
          // biome-ignore lint/suspicious/noArrayIndexKey: why: two events can share a time; their order is stable.
          key={`${point.at}-${index}`}
          style={{ left: `${(point.at / Math.max(1, duration)) * 100}%` }}
          data-past={index < passed || undefined}
        />
      ))}
    </span>
  );
}

/** Event lanes on one clock: where steps, failures and errors fall, and which of them the playhead has passed. */
export function Track({ block }: { block: Of<'track'> }) {
  const { data, duration } = useStory();
  const scrub = useScrubStrip();
  const second = usePlayhead((time) => Math.floor(time / 1000));
  return (
    <div className="st-data st-track" data-testid="story-track">
      {block.label ? <span className="st-data-label">{block.label}</span> : null}
      <div className="st-track-body">
        <span className="st-track-names" aria-hidden>
          {block.series.map((series) => (
            <span key={series}>{TRACK_NAMES[series] ?? series}</span>
          ))}
        </span>
        <div
          className="st-strip st-track-lanes"
          role="slider"
          tabIndex={0}
          aria-label="Event tracks: drag to seek"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={second * 1000}
          aria-valuetext={formatClock(second * 1000)}
          {...scrub}
        >
          {block.series.map((series) => (
            <TrackRow key={series} series={series} points={seriesPoints(series, undefined, data)} duration={duration} />
          ))}
          <Playhead duration={duration} />
        </div>
      </div>
    </div>
  );
}
