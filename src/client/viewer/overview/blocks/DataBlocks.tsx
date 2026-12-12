import { type PointerEvent, useRef } from 'react';

import {
  counterAt,
  rateBuckets,
  resolveSeries,
  type BlockV2,
  type SeriesId,
  type SeriesPoint,
  type SeriesSource,
} from '../../../../shared/overview-v2.ts';
import { formatClock } from '../../../../shared/replay.ts';
import { AnimatedNumber } from '../../../components/animated-number.tsx';
import { usePlayheadLine } from '../../../hooks/use-playhead-line.ts';
import { usePlayer, usePlayhead } from '../../../player.ts';

type Chart = Extract<BlockV2, { type: 'chart' }>;
type Counter = Extract<BlockV2, { type: 'counter' }>;
type Track = Extract<BlockV2, { type: 'track' }>;

const STRINGS = {
  none: 'No matching events in this recording.',
  seek: (title: string) => `${title}: click or drag to move the playhead`,
  total: (count: number) => `of ${count} in the run`,
  perSecond: 'per second',
  notCaptured: 'Not captured',
};

const SERIES_NAMES: Record<SeriesId, string> = {
  'network.requests': 'Requests',
  'network.failed': 'Failed requests',
  'console.errors': 'Errors',
  'console.warnings': 'Warnings',
  'console.messages': 'Console',
  steps: 'Steps',
  'perf.fps': 'Frame rate',
  'perf.long-tasks': 'Long tasks',
  'perf.slow-interactions': 'Slow interactions',
  'perf.layout-shifts': 'Layout shifts',
  'perf.memory': 'Memory',
  'perf.cpu': 'CPU',
};

const W = 1000;
const H = 120;

/** Click or drag on a plot to move the playhead; the player scrubs while the pointer is held. */
function useSeekSurface(duration: number) {
  const player = usePlayer();
  const seekTo = (event: PointerEvent<HTMLElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const fraction = Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width)));
    player.seek(fraction * duration);
  };
  return {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      event.currentTarget.setPointerCapture(event.pointerId);
      player.beginScrub();
      seekTo(event);
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) seekTo(event);
    },
    onPointerUp: (event: PointerEvent<HTMLElement>) => {
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
      event.currentTarget.releasePointerCapture(event.pointerId);
      player.endScrub();
    },
  };
}

function chartPath(points: readonly SeriesPoint[], agg: Chart['agg'], duration: number) {
  const x = (at: number) => (Math.min(duration, Math.max(0, at)) / Math.max(1, duration)) * W;
  if (agg === 'rate') {
    const buckets = rateBuckets(points, duration);
    const max = Math.max(1, ...buckets.map((bucket) => bucket.value));
    const y = (value: number) => H - (value / max) * (H - 8);
    const line = buckets
      .map((bucket, index) => `${index === 0 ? 'M' : 'L'}${x(bucket.at + 250).toFixed(1)},${y(bucket.value).toFixed(1)}`)
      .join(' ');
    return { max, area: `M0,${H} ${line.replace(/^M/, 'L')} L${W},${H} Z`, line, stems: [] };
  }
  if (agg === 'count') {
    const sorted = [...points].sort((a, b) => a.at - b.at);
    const max = Math.max(1, sorted.length);
    const y = (value: number) => H - (value / max) * (H - 8);
    const steps = sorted.map(
      (point, index) => `L${x(point.at).toFixed(1)},${y(index).toFixed(1)} L${x(point.at).toFixed(1)},${y(index + 1).toFixed(1)}`,
    );
    const line = `M0,${H} ${steps.join(' ')} L${W},${y(sorted.length).toFixed(1)}`;
    return { max, area: `${line} L${W},${H} Z`, line, stems: [] };
  }
  const max = Math.max(1, ...points.map((point) => point.value));
  const stems = points.map((point) => ({ x: x(point.at), y: H - (point.value / max) * (H - 8), at: point.at }));
  return { max, area: '', line: '', stems };
}

export function ChartBlock({ block, source, duration }: { block: Chart; source: SeriesSource; duration: number }) {
  const player = usePlayer();
  const plot = useRef<HTMLDivElement>(null);
  usePlayheadLine(plot, player);
  const seek = useSeekSurface(duration);
  const series = resolveSeries(block.series, block.filter, source);
  const empty = !series.captured ? series.missing : series.points.length === 0 ? STRINGS.none : undefined;
  const path = empty ? undefined : chartPath(series.points, block.agg, duration);
  const unit = block.unit ?? (block.agg === 'rate' ? STRINGS.perSecond : '');
  return (
    <figure className="bk-chart" data-empty={empty ? true : undefined}>
      <figcaption className="bk-data-title">
        <span>{block.title}</span>
        {path ? (
          <span className="bk-data-meta">
            max {Number.isInteger(path.max) ? path.max : path.max.toFixed(1)} {unit}
          </span>
        ) : null}
      </figcaption>
      {empty ? (
        <p className="bk-empty">{empty}</p>
      ) : (
        <div
          ref={plot}
          className="bk-plot"
          role="slider"
          tabIndex={-1}
          aria-label={STRINGS.seek(block.title)}
          aria-valuemin={0}
          aria-valuemax={duration}
          {...seek}
        >
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
            {path?.area ? <path className="bk-area" d={path.area} /> : null}
            {path?.line ? <path className="bk-line" d={path.line} vectorEffect="non-scaling-stroke" /> : null}
            {path?.stems.map((stem) => (
              <line key={stem.at} className="bk-stem" x1={stem.x} x2={stem.x} y1={H} y2={stem.y} vectorEffect="non-scaling-stroke" />
            ))}
          </svg>
          <span className="bk-future" aria-hidden="true" />
          <span className="bk-playhead" aria-hidden="true" />
        </div>
      )}
      {empty ? null : (
        <div className="bk-axis" aria-hidden="true">
          <span>0:00.0</span>
          <span>{formatClock(duration)}</span>
        </div>
      )}
    </figure>
  );
}

function counterTone(block: Counter, value: number | undefined) {
  if (value === undefined || !block.good) return undefined;
  if (block.good === 'zero') return value > 0 ? 'danger' : 'good';
  return value === 0 ? 'warn' : 'good';
}

export function CounterBlock({
  block,
  source,
  actionLabel,
  onAction,
}: {
  block: Counter;
  source: SeriesSource;
  actionLabel?: string | undefined;
  onAction?: (() => void) | undefined;
}) {
  const series = resolveSeries(block.series, block.filter, source);
  const value = usePlayhead((time) => (series.captured ? counterAt(series.points, block.agg, time) : undefined));
  const tone = counterTone(block, value);
  return (
    <div className="bk-counter" data-tone={tone}>
      <span className="bk-counter-label">{block.label}</span>
      {series.captured ? (
        <span className="bk-counter-value">
          <AnimatedNumber value={value ?? 0} />
          {block.agg === 'count' ? <span className="bk-counter-of">{STRINGS.total(series.points.length)}</span> : null}
        </span>
      ) : (
        <span className="bk-empty">{STRINGS.notCaptured}</span>
      )}
      {onAction && actionLabel ? (
        <button type="button" className="bk-link" onClick={onAction}>
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}

function TrackRow({ id, source, duration }: { id: SeriesId; source: SeriesSource; duration: number }) {
  const player = usePlayer();
  const series = resolveSeries(id, undefined, source);
  const passed = usePlayhead((time) => series.points.filter((point) => point.at <= time).length);
  const sorted = [...series.points].sort((a, b) => a.at - b.at);
  return (
    <li className="bk-track-row" data-series={id}>
      <span className="bk-track-name">{SERIES_NAMES[id]}</span>
      <span className="bk-lane">
        {series.captured ? (
          sorted.map((point, index) => (
            <button
              key={`${point.at}-${index}`}
              type="button"
              className="bk-dot"
              data-past={index < passed || undefined}
              style={{ left: `${(point.at / Math.max(1, duration)) * 100}%` }}
              aria-label={`${point.label}, ${formatClock(point.at)}`}
              title={`${point.label} · ${formatClock(point.at)}`}
              onClick={() => player.seek(point.at)}
            />
          ))
        ) : (
          <span className="bk-empty" title={series.missing}>
            {STRINGS.notCaptured}
          </span>
        )}
      </span>
    </li>
  );
}

export function TrackBlock({ block, source, duration }: { block: Track; source: SeriesSource; duration: number }) {
  const player = usePlayer();
  const lanes = useRef<HTMLDivElement>(null);
  usePlayheadLine(lanes, player);
  return (
    <figure className="bk-track">
      {block.title ? <figcaption className="bk-data-title">{block.title}</figcaption> : null}
      <div ref={lanes} className="bk-lanes">
        <ul>
          {block.series.map((id) => (
            <TrackRow key={id} id={id} source={source} duration={duration} />
          ))}
        </ul>
        <span className="bk-lane-overlay" aria-hidden="true">
          <span className="bk-playhead" />
        </span>
      </div>
    </figure>
  );
}
