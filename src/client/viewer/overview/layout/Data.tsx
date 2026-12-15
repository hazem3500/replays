import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

import { AnimatedIcon } from '../../../components/animated-icon.tsx';
import { usePlayheadProgress } from '../../../hooks/use-playhead-progress.ts';
import { usePlayer, usePlayhead } from '../../../player.ts';
import { formatClock } from '../../../../shared/replay.ts';
import type { LayoutDataBlock, LayoutMetric, OverviewAgg, OverviewSeriesQuery } from '../../../../shared/overview.ts';
import { bucketed, goodTone, seriesPoints, totalWithProgress, valueAt, type SeriesPoints } from './series.ts';
import { SourceLabel } from './SlotEdit.tsx';
import { useHolds, useLayout } from './when.ts';

const BUCKETS = 48;
const STEP_MS = 1000;
const STRINGS = {
  series: {
    'network.requests': 'Requests',
    'network.failed': 'Failed',
    'console.entries': 'Console',
    steps: 'Steps',
    'perf.fps': 'Frames per second',
    'perf.interactions': 'Interaction time',
    'perf.layoutShift': 'Layout shift',
  },
  of: (total: number) => `of ${total}`,
  perSecond: '/s',
  none: 'None yet',
  soFar: (count: number, time: number) => `${count} by ${formatClock(Math.floor(time / 1000) * 1000)}`,
  notRecorded: 'Not recorded',
  openPerformance: 'Open Performance',
  changes: 'At the playhead',
  scope: (title: string) => `${title}. Click, drag or use the arrow keys to move the playhead.`,
  peak: (value: number) => `peak ${value}`,
  tracks: 'Event tracks',
};

type ChartBlock = Extract<LayoutDataBlock, { kind: 'chart' }>;
type TracksBlock = Extract<LayoutDataBlock, { kind: 'tracks' }>;
type CounterBlock = Extract<LayoutDataBlock, { kind: 'counter' }>;
type Captured = Extract<SeriesPoints, { captured: true }>;

const label = (query: OverviewSeriesQuery) => STRINGS.series[query.series];

/** An honest empty state for a series the recorder never measured: what is missing and where to look instead. */
function Missing({ reason }: { reason: string }) {
  const { open } = useLayout();
  return (
    <div className="lo-missing">
      <AnimatedIcon name="circle-dashed" size={14} trigger="none" />
      <p>{reason}</p>
      <button type="button" className="lo-link" onClick={() => open({ id: 'perf', title: STRINGS.openPerformance, tab: 'performance' })}>
        {STRINGS.openPerformance}
      </button>
    </div>
  );
}

function Metric({ metric }: { metric: LayoutMetric }) {
  const { data, duration } = useLayout();
  const lit = useHolds(metric.when);
  const points = metric.query ? seriesPoints(metric.query, data) : undefined;
  const agg = metric.query?.agg;
  const live = usePlayhead((time) => (points ? totalWithProgress(points, agg, time, duration).total : undefined));
  const soFar = usePlayhead((time) => {
    const { soFar: count } = points ? totalWithProgress(points, agg, time, duration) : { soFar: undefined };
    return count === undefined ? undefined : STRINGS.soFar(count, time);
  });
  const missing = points !== undefined && !points.captured;
  const shown = metric.value ?? (missing ? STRINGS.notRecorded : String(live ?? STRINGS.none));
  return (
    <li className="lo-stat" data-lit={lit || undefined} data-tone={metric.value ? undefined : goodTone(metric.good, live)}>
      <span className="lo-stat-value" data-text={missing || metric.value !== undefined || live === undefined || undefined} title={shown}>
        {shown}
      </span>
      <span className="lo-stat-label" title={metric.label}>
        {metric.label}
      </span>
      {soFar ? <span className="lo-stat-sofar">{soFar}</span> : null}
    </li>
  );
}

function counterUnit(agg: OverviewAgg, points: Captured, duration: number) {
  if (agg === 'count') return STRINGS.of(valueAt(points, 'count', duration) ?? 0);
  return agg === 'rate' ? STRINGS.perSecond : points.unit;
}

/** An author's counter, read like the change metrics beside it, with its whole-recording total as the small print. */
function Counter({ block }: { block: CounterBlock }) {
  const { data, duration } = useLayout();
  const lit = useHolds(block.when);
  const points = seriesPoints(block.query, data);
  const value = usePlayhead((time) => valueAt(points, block.query.agg, time));
  if (!points.captured)
    return (
      <li className="lo-stat" data-lit={lit || undefined} title={points.reason}>
        <span className="lo-stat-value" data-text>
          {STRINGS.notRecorded}
        </span>
        <span className="lo-stat-label" title={block.label}>
          {block.label}
        </span>
      </li>
    );
  const agg = block.query.agg ?? 'count';
  const small = counterUnit(agg, points, duration);
  return (
    <li className="lo-stat" data-lit={lit || undefined} data-tone={goodTone(block.good, value)}>
      <span className="lo-stat-value" data-text={value === undefined || undefined}>
        {value ?? STRINGS.none}
        {value !== undefined ? <small>{small}</small> : null}
      </span>
      <span className="lo-stat-label" title={block.label}>
        {block.label}
      </span>
    </li>
  );
}

/** The live numbers of the current moment: the change metrics, then any counters the author added. */
export function Stats({ id, metrics, counters }: { id: string; metrics: LayoutMetric[]; counters: CounterBlock[] }) {
  return (
    <section className="lo-stats" aria-label={STRINGS.changes}>
      <ul>
        {metrics.map((metric) => (
          <Metric key={metric.id} metric={metric} />
        ))}
        {counters.map((block) => (
          <Counter key={block.id} block={block} />
        ))}
      </ul>
      <SourceLabel slot="changes" id={id} />
    </section>
  );
}

/** Pointer and keyboard seeking for a plot: click to jump, drag to scrub (held by pointer capture), arrows to step. */
function useScrub(title: string) {
  const { duration, seek } = useLayout();
  const player = usePlayer();
  const [dragging, setDragging] = useState(false);
  const now = usePlayhead((time) => (time >= duration ? duration : Math.floor(time / 100) * 100));
  const at = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return Math.round(Math.min(1, Math.max(0, (event.clientX - box.left) / Math.max(1, box.width))) * duration);
  };
  const keyTarget = (event: KeyboardEvent<HTMLElement>) => {
    const step = event.shiftKey ? STEP_MS * 5 : STEP_MS;
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') return player.getTime() + step;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') return player.getTime() - step;
    if (event.key === 'Home') return 0;
    if (event.key === 'End') return duration;
    return;
  };
  return {
    role: 'slider',
    tabIndex: 0,
    'aria-label': STRINGS.scope(title),
    'aria-valuemin': 0,
    'aria-valuemax': duration,
    'aria-valuenow': now,
    'aria-valuetext': formatClock(now),
    'data-dragging': dragging || undefined,
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (!event.isPrimary || event.button !== 0 || dragging) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      setDragging(true);
      seek({ at: at(event) });
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      if (dragging && event.currentTarget.hasPointerCapture(event.pointerId)) seek({ at: at(event) });
    },
    onLostPointerCapture: () => setDragging(false),
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      const next = keyTarget(event);
      if (next === undefined) return;
      event.preventDefault();
      event.stopPropagation();
      seek({ at: Math.min(duration, Math.max(0, next)) });
    },
  } as const;
}

function Playhead() {
  const { duration } = useLayout();
  const line = useRef<HTMLSpanElement>(null);
  usePlayheadProgress(line, duration);
  return <span ref={line} className="lo-playhead" aria-hidden="true" />;
}

function Bars({ buckets }: { buckets: number[] }) {
  const { duration } = useLayout();
  // why: the played edge moves one bucket at a time, so bars re-render 48 times a recording, not on every tick.
  const reached = usePlayhead((time) => Math.floor((time / Math.max(1, duration)) * BUCKETS));
  const peak = Math.max(1, ...buckets);
  const bars = buckets.map((value, index) => ({ value, index })).filter((bar) => bar.value > 0);
  return (
    <svg className="lo-bars" viewBox={`0 0 ${BUCKETS} 100`} preserveAspectRatio="none" aria-hidden="true">
      {bars.map(({ value, index }) => (
        <rect
          key={index}
          x={index + 0.15}
          width={0.7}
          y={100 - (value / peak) * 100}
          height={(value / peak) * 100}
          data-played={index <= reached || undefined}
        />
      ))}
    </svg>
  );
}

const bucketsOf = (points: Captured, block: ChartBlock, duration: number) => bucketed(points, block.query.agg, duration, BUCKETS);

const trackKey = (query: OverviewSeriesQuery) => `${query.series}:${JSON.stringify(query.filter ?? {})}`;

function Lane({ query, lit }: { query: OverviewSeriesQuery; lit: boolean }) {
  const { data, duration } = useLayout();
  const lane = seriesPoints(query, data);
  const ticks = lane.captured ? lane.times.map((at, tick) => ({ at, tick })) : [];
  return (
    <div className="lo-lane" data-lit={lit || undefined} data-series={query.series} data-empty={!lane.captured || undefined}>
      {ticks.map(({ at, tick }) => (
        <span key={tick} className="lo-tick" style={{ left: `${(at / Math.max(1, duration)) * 100}%` }} />
      ))}
    </div>
  );
}

interface ScopeChartProps {
  chart: ChartBlock;
  points: SeriesPoints | undefined;
  duration: number;
}

const scopeBuckets = ({ chart, points, duration }: ScopeChartProps) => (points?.captured ? bucketsOf(points, chart, duration) : undefined);

function ChartName(props: ScopeChartProps) {
  const lit = useHolds(props.chart.when);
  const buckets = scopeBuckets(props);
  return (
    <span className="lo-scope-chart-name" title={props.chart.title} data-lit={lit || undefined}>
      <b>{props.chart.title}</b>
      {buckets ? <span>{STRINGS.peak(Math.max(0, ...buckets))}</span> : null}
    </span>
  );
}

function ScopeChart(props: ScopeChartProps) {
  const lit = useHolds(props.chart.when);
  const buckets = scopeBuckets(props);
  return (
    <div className="lo-scope-chart" data-lit={lit || undefined} data-empty={!buckets || undefined}>
      {buckets ? <Bars buckets={buckets} /> : null}
    </div>
  );
}

/**
 * The page's instrument: one chart and the event tracks on a shared time axis with one playhead through both, so the
 * reader sees where the run is and what happened around it. invariant: rows keep their boxes whatever was recorded.
 */
export function Scope({ chart, tracks }: { chart?: ChartBlock | undefined; tracks?: TracksBlock | undefined }) {
  const { data, duration } = useLayout();
  const tracksLit = useHolds(tracks?.when);
  const scrub = useScrub(chart?.title ?? tracks?.title ?? STRINGS.tracks);
  const points = chart ? seriesPoints(chart.query, data) : undefined;
  const queries = tracks?.tracks ?? [];
  return (
    <figure className="lo-scope">
      {tracks?.title ? <figcaption>{tracks.title}</figcaption> : null}
      <div className="lo-scope-names" aria-hidden="true">
        {chart ? <ChartName chart={chart} points={points} duration={duration} /> : null}
        {queries.map((query) => (
          <span className="lo-track-name" title={label(query)} data-lit={tracksLit || undefined} key={trackKey(query)}>
            {label(query)}
          </span>
        ))}
      </div>
      <div className="lo-scope-plot" {...scrub}>
        {chart ? <ScopeChart chart={chart} points={points} duration={duration} /> : null}
        {queries.map((query) => (
          <Lane key={trackKey(query)} query={query} lit={tracksLit} />
        ))}
        <Playhead />
      </div>
      <div className="lo-axis" aria-hidden="true">
        <span>0:00</span>
        <span>{formatClock(duration)}</span>
      </div>
      {points && !points.captured ? <Missing reason={points.reason} /> : null}
    </figure>
  );
}

/** A chart beyond the first: smaller and quieter, seeking the same way as the scope. */
function Chart({ block }: { block: ChartBlock }) {
  const { data, duration } = useLayout();
  const lit = useHolds(block.when);
  const points = seriesPoints(block.query, data);
  const scrub = useScrub(block.title);
  return (
    <figure className="lo-chart" data-lit={lit || undefined}>
      <figcaption>{block.title}</figcaption>
      {points.captured ? (
        <div className="lo-chart-plot" {...scrub}>
          <Bars buckets={bucketsOf(points, block, duration)} />
          <Playhead />
        </div>
      ) : (
        <Missing reason={points.reason} />
      )}
    </figure>
  );
}

export function DataBlock({ block }: { block: LayoutDataBlock }) {
  if (block.kind === 'chart') return <Chart block={block} />;
  if (block.kind === 'tracks') return <Scope tracks={block} />;
  return (
    <ul className="lo-stats-solo">
      <Counter block={block} />
    </ul>
  );
}
