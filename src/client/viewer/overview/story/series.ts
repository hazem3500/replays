import type { ReplayPerformanceTrack } from '../../../../shared/replay.ts';
import { focusPattern, networkMatcher } from '../../../../shared/run-focus.ts';
import { seriesInfo, type StoryAggregation } from '../../../../shared/story-series.ts';
import { countAtOrBefore } from '../../../timeline.ts';
import type { FrameBand } from '../../performance/frames.ts';
import { isStoryStep, type OverviewData } from '../resolve.ts';

/** One point of a series on the player's clock; event series carry value 1. */
export interface SeriesPoint {
  at: number;
  value: number;
}

export interface StorySeriesData extends OverviewData {
  performance?: ReplayPerformanceTrack | undefined;
  frames?: readonly FrameBand[] | undefined;
}

const LEVEL_OF: Readonly<Record<string, string>> = { 'console.errors': 'error', 'console.warnings': 'warn' };

const events = (ats: readonly number[]): SeriesPoint[] => ats.map((at) => ({ at, value: 1 })).sort((a, b) => a.at - b.at);

/**
 * The points a series names, filtered, or `undefined` when this recording did not capture it (the block then shows
 * its empty state: never a flat line pretending to be data).
 */
export function seriesPoints(series: string, filter: string | undefined, data: StorySeriesData): SeriesPoint[] | undefined {
  const info = seriesInfo(series);
  if (!info || info.missing) return undefined;
  if (series === 'steps') return events(data.steps.filter(isStoryStep).map((step) => step.at));
  if (series.startsWith('network.')) {
    const test = filter ? networkMatcher(filter) : () => true;
    return events(data.requests.filter((row) => (series === 'network.failed' ? row.failed : true) && test(row)).map((row) => row.at));
  }
  if (series.startsWith('console.')) {
    const level = LEVEL_OF[series];
    const test = filter ? focusPattern(filter) : () => true;
    return events(data.console.filter((entry) => (!level || entry.level === level) && test(entry.message)).map((entry) => entry.at));
  }
  const perf = data.performance;
  if (series === 'perf.fps') return data.frames?.length ? data.frames.map((band) => ({ at: band.at, value: band.fps })) : undefined;
  if (!perf) return undefined;
  const entries = (kinds: readonly string[]) =>
    perf.entries.filter((entry) => kinds.includes(entry.kind)).map((entry) => ({ at: entry.at, value: entry.value }));
  if (series === 'perf.longtasks') return entries(['long-task']);
  if (series === 'perf.interactions') return entries(['slow-interaction']);
  if (series === 'perf.paints') return entries(['first-contentful-paint', 'largest-contentful-paint']);
  if (series === 'perf.layoutShifts') return perf.layoutShifts?.map((shift) => ({ at: shift.at, value: shift.value }));
  // why: app panel samples have no numeric series in the capture format yet; the name is reserved and shows empty.
  return undefined;
}

/** The value at `time`: how many so far, per second over the last second, the latest, the highest, or the total. */
export function aggregateAt(points: readonly SeriesPoint[], agg: StoryAggregation, time: number): number {
  const ats = points.map((point) => point.at);
  const upto = countAtOrBefore(ats, time);
  if (agg === 'count') return upto;
  if (agg === 'rate') return upto - countAtOrBefore(ats, time - 1000);
  const seen = points.slice(0, upto);
  if (agg === 'latest') return seen.at(-1)?.value ?? 0;
  if (agg === 'max') return seen.reduce((top, point) => Math.max(top, point.value), 0);
  return seen.reduce((total, point) => total + point.value, 0);
}

/** Bucketed values across the whole recording, for a chart: events summed per bucket (per second for `rate`), values by `agg`. */
export function bucketed(points: readonly SeriesPoint[], agg: StoryAggregation, bucket: number, duration: number) {
  const count = Math.max(1, Math.ceil(duration / bucket));
  const values = Array.from({ length: count }, () => 0);
  for (const point of points) {
    const index = Math.min(count - 1, Math.max(0, Math.floor(point.at / bucket)));
    if (agg === 'latest' || agg === 'max') values[index] = Math.max(values[index] ?? 0, point.value);
    else values[index] = (values[index] ?? 0) + point.value;
  }
  if (agg === 'rate') return values.map((value) => (value * 1000) / bucket);
  return values;
}

/** A number the way a counter shows it: whole counts, one decimal for rates and scores. */
export const formatValue = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(value < 10 ? 1 : 0));
