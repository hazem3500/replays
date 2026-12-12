/**
 * The series a story's data directives (`::counter`, `::chart`, `::track`) can read: what the recording captured, on
 * the player's clock. A known name the recording did not capture renders a clear "not recorded" state, never a line.
 *
 * Event series are times (one point per request, error, step); value series carry a number per point (FPS per second,
 * a long task's length). Aggregations: `count` (so far), `rate` (per second), `latest`, `max` and `sum` (value series).
 */

export type StoryAggregation = 'count' | 'rate' | 'latest' | 'max' | 'sum';

export interface StorySeriesInfo {
  /** `event`: every point counts once; `value`: every point carries a number. */
  shape: 'event' | 'value';
  /** What one point is, for docs, the schema command and the empty state. */
  about: string;
  /** What `filter=` narrows by; absent, the series takes no filter. */
  filter?: 'request' | 'text';
  /** The unit a value series' numbers are in. */
  unit?: string;
  /** Not captured by any recording today; the directive is valid and always shows the empty state. */
  missing?: true;
}

export const STORY_SERIES: Readonly<Record<string, StorySeriesInfo>> = {
  'network.requests': { shape: 'event', about: 'a request sent', filter: 'request' },
  'network.failed': { shape: 'event', about: 'a request that failed or answered 4xx/5xx', filter: 'request' },
  'console.errors': { shape: 'event', about: 'a console error', filter: 'text' },
  'console.warnings': { shape: 'event', about: 'a console warning', filter: 'text' },
  'console.entries': { shape: 'event', about: 'any console line', filter: 'text' },
  steps: { shape: 'event', about: 'a recorded step' },
  'perf.fps': { shape: 'value', about: 'frames painted in one second', unit: 'fps' },
  'perf.longtasks': { shape: 'value', about: 'a long task on the main thread', unit: 'ms' },
  'perf.interactions': { shape: 'value', about: 'a slow interaction', unit: 'ms' },
  'perf.layoutShifts': { shape: 'value', about: 'a layout shift', unit: 'score' },
  'perf.paints': { shape: 'value', about: 'a first or largest contentful paint', unit: 'ms' },
  'perf.cpu': { shape: 'value', about: 'CPU use', unit: '%', missing: true },
  'perf.memory': { shape: 'value', about: 'JS heap size', unit: 'MB', missing: true },
};

/** `panel.<id>` reads an app panel's numeric samples; any id is accepted, a panel the recording lacks shows the empty state. */
export const PANEL_SERIES = /^panel\.[a-z0-9][a-z0-9-]{0,40}$/;

export const STORY_AGGREGATIONS: readonly StoryAggregation[] = ['count', 'rate', 'latest', 'max', 'sum'];

export function seriesInfo(name: string): StorySeriesInfo | undefined {
  if (Object.hasOwn(STORY_SERIES, name)) return STORY_SERIES[name];
  if (PANEL_SERIES.test(name)) return { shape: 'value', about: 'an app panel sample' };
  return undefined;
}

/** Why an aggregation does not fit a series, or undefined when it does. */
export function aggregationProblem(series: string, agg: StoryAggregation): string | undefined {
  const info = seriesInfo(series);
  if (!info) return undefined;
  if (info.shape === 'event' && (agg === 'latest' || agg === 'max' || agg === 'sum'))
    return `agg=${agg} needs a value series; ${series} is events, use count or rate`;
  return undefined;
}
