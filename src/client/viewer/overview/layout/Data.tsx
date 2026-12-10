import { useRef, useState, type PointerEvent } from 'react';

import { AnimatedIcon } from '../../../components/animated-icon.tsx';
import { usePlayheadProgress } from '../../../hooks/use-playhead-progress.ts';
import { usePlayhead } from '../../../player.ts';
import { formatClock } from '../../../../shared/replay.ts';
import type { LayoutDataBlock, LayoutMetric, OverviewSeriesQuery } from '../../../../shared/overview.ts';
import { bucketed, goodTone, seriesPoints, valueAt, type SeriesPoints } from './series.ts';
import { SourceLabel } from './SlotEdit.tsx';
import { useHolds, useLayout } from './when.ts';

const BUCKETS = 48;
const STRINGS = {
  series: {
    'network.requests': 'Requests',
    'network.failed': 'Failed requests',
    'console.entries': 'Console',
    steps: 'Steps',
    'perf.fps': 'Frames per second',
    'perf.interactions': 'Interaction time',
    'perf.layoutShift': 'Layout shift',
  },
  of: (total: number) => `of ${total} in the whole recording`,
  perSecond: 'in the last second',
  latest: 'latest reading',
  none: 'Nothing yet',
  notRecorded: 'Not recorded',
  openPerformance: 'Open Performance',
  changes: 'At the playhead',
  chartLabel: (title: string) => `${title}. Click or drag to move the playhead.`,
  peak: (value: number, unit: string) => `Peak ${value} ${unit}`,
  tracks: 'Event tracks',
  seekTo: (at: number) => `Go to ${formatClock(at)}`,
};

const label = (query: OverviewSeriesQuery) => STRINGS.series[query.series];

/** A series' value at this column's playhead; re-renders only when the folded number changes. */
function useValue(points: SeriesPoints, query: OverviewSeriesQuery) {
  return usePlayhead((time) => valueAt(points, query.agg, time));
}

function Missing({ reason }: { reason: string }) {
  const { open } = useLayout();
  return (
    <div className="lo-missing">
      <AnimatedIcon name="circle-dashed" size={16} trigger="none" />
      <p>{reason}</p>
      <button type="button" className="lo-button" onClick={() => open({ id: 'perf', title: STRINGS.openPerformance, tab: 'performance' })}>
        {STRINGS.openPerformance}
      </button>
    </div>
  );
}

function Metric({ metric }: { metric: LayoutMetric }) {
  const { data } = useLayout();
  const lit = useHolds(metric.when);
  const points = metric.query ? seriesPoints(metric.query, data) : undefined;
  const live = usePlayhead((time) => (points && metric.query ? valueAt(points, metric.query.agg, time) : undefined));
  const shown = metric.value ?? (points && !points.captured ? STRINGS.notRecorded : String(live ?? 0));
  return (
    <li className="lo-metric" data-lit={lit || undefined} data-tone={metric.value ? undefined : goodTone(metric.good, live)}>
      <span className="lo-metric-value">{shown}</span>
      <span className="lo-metric-label">{metric.label}</span>
    </li>
  );
}

export function ChangesStrip({ id, metrics }: { id: string; metrics: LayoutMetric[] }) {
  return (
    <section className="lo-changes" aria-label={STRINGS.changes}>
      <ul>
        {metrics.map((metric) => (
          <Metric key={metric.id} metric={metric} />
        ))}
      </ul>
      <SourceLabel slot="changes" id={id} />
    </section>
  );
}

function Counter({ block }: { block: Extract<LayoutDataBlock, { kind: 'counter' }> }) {
  const { data, duration } = useLayout();
  const lit = useHolds(block.when);
  const points = seriesPoints(block.query, data);
  const value = useValue(points, block.query);
  if (!points.captured) return <Missing reason={points.reason} />;
  const agg = block.query.agg ?? 'count';
  const foot = agg === 'count' ? STRINGS.of(valueAt(points, 'count', duration) ?? 0) : agg === 'rate' ? STRINGS.perSecond : STRINGS.latest;
  return (
    <div className="lo-counter" data-lit={lit || undefined} data-tone={goodTone(block.good, value)}>
      <span className="lo-counter-label">{block.label}</span>
      <span className="lo-counter-value" aria-live="polite">
        {value ?? STRINGS.none}
        {value !== undefined && points.unit !== 'requests' && points.unit !== 'entries' && points.unit !== 'steps' ? (
          <small>{points.unit}</small>
        ) : null}
      </span>
      <span className="lo-counter-foot">{foot}</span>
    </div>
  );
}

/** Pointer seeking shared by the chart and the tracks: click to jump, drag to scrub, held by pointer capture. */
function useScrub() {
  const { duration, seek } = useLayout();
  const [dragging, setDragging] = useState(false);
  const at = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return Math.round(Math.min(1, Math.max(0, (event.clientX - box.left) / Math.max(1, box.width))) * duration);
  };
  return {
    dragging,
    handlers: {
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        if (event.button !== 0 || dragging) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        setDragging(true);
        seek({ at: at(event) });
      },
      onPointerMove: (event: PointerEvent<HTMLElement>) => {
        if (dragging) seek({ at: at(event) });
      },
      onPointerUp: () => setDragging(false),
      onPointerCancel: () => setDragging(false),
    },
  };
}

function Playhead() {
  const { duration } = useLayout();
  const line = useRef<HTMLSpanElement>(null);
  usePlayheadProgress(line, duration);
  return <span ref={line} className="lo-playhead" aria-hidden="true" />;
}

function Chart({ block }: { block: Extract<LayoutDataBlock, { kind: 'chart' }> }) {
  const { data, duration } = useLayout();
  const lit = useHolds(block.when);
  const points = seriesPoints(block.query, data);
  const reached = usePlayhead((time) => Math.floor((time / Math.max(1, duration)) * BUCKETS));
  const { dragging, handlers } = useScrub();
  if (!points.captured)
    return (
      <figure className="lo-chart" data-empty>
        <figcaption>{block.title}</figcaption>
        <Missing reason={points.reason} />
      </figure>
    );
  const buckets = bucketed(points, block.query.agg, duration, BUCKETS);
  const peak = Math.max(1, ...buckets);
  return (
    <figure className="lo-chart" data-lit={lit || undefined}>
      <figcaption>
        {block.title}
        <span>{STRINGS.peak(Math.max(0, ...buckets), points.unit)}</span>
      </figcaption>
      <div
        className="lo-chart-plot"
        data-dragging={dragging || undefined}
        role="slider"
        aria-label={STRINGS.chartLabel(block.title)}
        aria-valuemin={0}
        aria-valuemax={duration}
        tabIndex={-1}
        {...handlers}
      >
        <svg viewBox={`0 0 ${BUCKETS} 100`} preserveAspectRatio="none" aria-hidden="true">
          {buckets.map((value, index) =>
            value > 0 ? (
              <rect
                key={index}
                x={index + 0.15}
                width={0.7}
                y={100 - (value / peak) * 96}
                height={(value / peak) * 96}
                data-played={index <= reached || undefined}
              />
            ) : null,
          )}
        </svg>
        <Playhead />
      </div>
      <div className="lo-axis" aria-hidden="true">
        <span>0:00</span>
        <span>{formatClock(duration)}</span>
      </div>
    </figure>
  );
}

function Tracks({ block }: { block: Extract<LayoutDataBlock, { kind: 'tracks' }> }) {
  const { data, duration } = useLayout();
  const { dragging, handlers } = useScrub();
  return (
    <figure className="lo-tracks">
      <figcaption>{block.title ?? STRINGS.tracks}</figcaption>
      <div className="lo-tracks-body">
        <ul className="lo-track-names" aria-hidden="true">
          {block.tracks.map((query) => (
            <li key={`${query.series}-${JSON.stringify(query.filter ?? {})}`}>{label(query)}</li>
          ))}
        </ul>
        <div className="lo-track-lanes" data-dragging={dragging || undefined} {...handlers}>
          {block.tracks.map((query) => {
            const points = seriesPoints(query, data);
            return (
              <div
                key={`${query.series}-${JSON.stringify(query.filter ?? {})}`}
                className="lo-lane"
                data-series={query.series}
                data-empty={!points.captured || undefined}
              >
                {points.captured
                  ? points.times.map((at, index) => (
                      <span key={`${at}-${index}`} className="lo-tick" style={{ left: `${(at / Math.max(1, duration)) * 100}%` }} />
                    ))
                  : null}
              </div>
            );
          })}
          <Playhead />
        </div>
      </div>
    </figure>
  );
}

export function DataBlock({ block }: { block: LayoutDataBlock }) {
  if (block.kind === 'counter') return <Counter block={block} />;
  if (block.kind === 'chart') return <Chart block={block} />;
  return <Tracks block={block} />;
}
