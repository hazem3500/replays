import type { OverviewAgg, OverviewSeriesQuery } from '../../../../shared/overview.ts';
import type { ReplayPerformanceTrack } from '../../../../shared/replay.ts';
import { countAtOrBefore } from '../../../timeline.ts';
import { isStoryStep, type OverviewData } from '../resolve.ts';

/** What the layout's data blocks read: the overview's rows plus the performance track. */
export interface LayoutData extends OverviewData {
  performance?: ReplayPerformanceTrack | undefined;
}

/**
 * A series as points on the replay clock. `captured: false` means the recorder never measured it, which the blocks show
 * as a plain empty state; invariant: a missing series never draws a line of zeros.
 */
export type SeriesPoints = { captured: true; times: number[]; values?: number[]; unit: string } | { captured: false; reason: string };

const RATE_WINDOW_MS = 1000;
const STRINGS = {
  fps: 'Frame pacing was not recorded for this session.',
  interactions: 'Interaction timing was not recorded for this session.',
  layoutShift: 'Layout shifts were not recorded for this session.',
};

const sortedTimes = (rows: readonly { at: number }[]) => rows.map((row) => row.at).toSorted((a, b) => a - b);

function withValues(rows: readonly { at: number; value: number }[], unit: string): SeriesPoints {
  const sorted = rows.toSorted((a, b) => a.at - b.at);
  return { captured: true, times: sorted.map((row) => row.at), values: sorted.map((row) => row.value), unit };
}

function networkPoints(query: OverviewSeriesQuery, data: LayoutData): SeriesPoints {
  const filter = query.filter ?? {};
  const urlPart = filter.url?.toLowerCase();
  const rows = data.requests.filter(
    (row) =>
      (query.series === 'network.requests' || row.failed) &&
      (!filter.method || row.method.toUpperCase() === filter.method) &&
      (!urlPart || row.url.toLowerCase().includes(urlPart)) &&
      (filter.status === undefined || row.status === filter.status),
  );
  return { captured: true, times: sortedTimes(rows), unit: 'requests' };
}

function consolePoints(query: OverviewSeriesQuery, data: LayoutData): SeriesPoints {
  const filter = query.filter ?? {};
  const textPart = filter.text?.toLowerCase();
  const rows = data.console.filter(
    (row) => (!filter.level || row.level === filter.level) && (!textPart || row.message.toLowerCase().includes(textPart)),
  );
  return { captured: true, times: sortedTimes(rows), unit: 'entries' };
}

function fpsPoints(perf: ReplayPerformanceTrack | undefined): SeriesPoints {
  const frames = perf?.frames ?? [];
  if (!frames.length) return { captured: false, reason: STRINGS.fps };
  return withValues(
    frames.map((frame) => ({ at: frame.at, value: frame.elapsed > 0 ? Math.round((frame.frames * 1000) / frame.elapsed) : 0 })),
    'fps',
  );
}

function interactionPoints(perf: ReplayPerformanceTrack | undefined): SeriesPoints {
  const measured = perf?.interactions?.length
    ? perf.interactions.map((item) => ({ at: item.at, value: item.duration }))
    : (perf?.entries ?? []).filter((entry) => entry.kind === 'slow-interaction').map((entry) => ({ at: entry.at, value: entry.value }));
  if (measured.length === 0 && perf?.supported.includes('event') !== true) return { captured: false, reason: STRINGS.interactions };
  return withValues(measured, 'ms');
}

function performancePoints(series: OverviewSeriesQuery['series'], perf: ReplayPerformanceTrack | undefined): SeriesPoints {
  if (series === 'perf.fps') return fpsPoints(perf);
  if (series === 'perf.interactions') return interactionPoints(perf);
  const shifts = perf?.layoutShifts;
  if (!shifts) return { captured: false, reason: STRINGS.layoutShift };
  return withValues(
    shifts.map((shift) => ({ at: shift.at, value: shift.value })),
    'CLS',
  );
}

/** The rows a query names, in time order. */
export function seriesPoints(query: OverviewSeriesQuery, data: LayoutData): SeriesPoints {
  if (query.series === 'network.requests' || query.series === 'network.failed') return networkPoints(query, data);
  if (query.series === 'console.entries') return consolePoints(query, data);
  if (query.series === 'steps') return { captured: true, times: sortedTimes(data.steps.filter(isStoryStep)), unit: 'steps' };
  return performancePoints(query.series, data.performance);
}

/** The series folded at `time`: everything so far, the last second's rate, or the latest measured value. */
export function valueAt(points: SeriesPoints, agg: OverviewAgg | undefined, time: number): number | undefined {
  if (!points.captured) return undefined;
  const reached = countAtOrBefore(points.times, time);
  if (agg === 'latest') return reached ? (points.values?.[reached - 1] ?? reached) : undefined;
  if (agg === 'rate') return reached - countAtOrBefore(points.times, time - RATE_WINDOW_MS);
  return reached;
}

/** `count` buckets across the recording, each the sum (or the latest value) of the points inside it. */
export function bucketed(points: SeriesPoints, agg: OverviewAgg | undefined, duration: number, count: number): number[] {
  if (!points.captured) return [];
  const size = Math.max(1, duration) / count;
  const out = Array.from({ length: count }, () => 0);
  for (const [index, at] of points.times.entries()) {
    const bucket = Math.min(count - 1, Math.max(0, Math.floor(at / size)));
    out[bucket] = agg === 'latest' ? (points.values?.[index] ?? 1) : (out[bucket] ?? 0) + 1;
  }
  if (agg === 'rate') return out.map((value) => Math.round((value * 1000) / size));
  return out;
}

/** The number's tone: `zero` is good at 0 and flagged above it, `nonzero` the other way round. */
export function goodTone(good: 'zero' | 'nonzero' | undefined, value: number | undefined): 'danger' | 'good' | undefined {
  if (value === undefined || !good) return;
  return (good === 'zero') === value > 0 ? 'danger' : 'good';
}

/**
 * A count series as its whole-recording total plus how far the playhead has got. `soFar` is set only while it differs from
 * the total, so a finished or empty count shows one number.
 */
export function totalWithProgress(points: SeriesPoints, agg: OverviewAgg | undefined, time: number, duration: number) {
  if (!points.captured || (agg && agg !== 'count')) return { total: valueAt(points, agg, time), soFar: undefined };
  const total = valueAt(points, 'count', Math.max(duration, time)) ?? 0;
  const soFar = valueAt(points, 'count', time) ?? 0;
  return { total, soFar: soFar === total ? undefined : soFar };
}
