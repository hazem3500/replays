import type { ReplayBundle } from './replay.ts';
import { sampleFps } from './frame-timing.ts';
import { focusPattern } from './run-focus.ts';
import { assertKnownKeys, isRecord, oneOf } from './validate.ts';
import { assertText } from './overview-blocks.ts';

/**
 * The series a chart, counter or track block points at. Each is a list of timed points read from what the recorder
 * already captured; `perf.memory` and `perf.cpu` are named so an author can ask for them, but the recorder does not
 * capture them yet, so they always resolve to "not captured" and render an empty state, never a made-up line.
 */
export const SERIES_IDS = [
  'network.requests',
  'network.failed',
  'console.errors',
  'console.warnings',
  'console.messages',
  'steps',
  'perf.fps',
  'perf.long-tasks',
  'perf.slow-interactions',
  'perf.layout-shifts',
  'perf.memory',
  'perf.cpu',
] as const;

export type SeriesId = (typeof SERIES_IDS)[number];

/** Narrows a series. `url` and `text` are search patterns (`*` wildcards); `status` is a code or a class like `4xx`. */
export interface SeriesFilter {
  method?: string;
  url?: string;
  status?: number | '2xx' | '3xx' | '4xx' | '5xx';
  text?: string;
}

export interface SeriesPoint {
  at: number;
  /** The point's own number: a duration, an FPS reading, a shift score; 1 for a plain event. */
  value: number;
  label: string;
}

/** `captured: false` means the recording holds no data of this kind at all, which the UI says instead of drawing zero. */
export interface ResolvedSeries {
  id: SeriesId;
  captured: boolean;
  points: SeriesPoint[];
  /** Why it is empty, in words a reader understands. */
  missing?: string;
}

export function assertSeriesFilter(value: unknown, where: string) {
  if (!isRecord(value)) throw new Error(`${where} must be an object`);
  assertKnownKeys(value, new Set(['method', 'url', 'status', 'text']), where);
  if (value.method !== undefined && !(typeof value.method === 'string' && /^[A-Za-z]{3,7}$/.test(value.method)))
    throw new Error(`${where}.method must be an HTTP method`);
  if (value.url !== undefined) assertText(value.url, `${where}.url`, 200);
  if (value.text !== undefined) assertText(value.text, `${where}.text`, 200);
  const statusOk =
    (Number.isInteger(value.status) && Number(value.status) >= 100 && Number(value.status) <= 599) ||
    oneOf(['2xx', '3xx', '4xx', '5xx'])(value.status);
  if (value.status !== undefined && !statusOk) throw new Error(`${where}.status must be a status code or 2xx to 5xx`);
}

export interface SeriesRequest {
  at: number;
  method: string;
  url: string;
  status?: number | undefined;
  failed: boolean;
  duration?: number | undefined;
}

export type SeriesSource = Pick<ReplayBundle, 'steps' | 'console' | 'performance'> & { requests: readonly SeriesRequest[] };

function statusMatches(status: number | undefined, wanted: SeriesFilter['status']) {
  if (wanted === undefined) return true;
  if (status === undefined) return false;
  return typeof wanted === 'number' ? status === wanted : Math.floor(status / 100) === Number(wanted[0]);
}

function requestTest(filter: SeriesFilter | undefined) {
  const url = filter?.url ? focusPattern(filter.url) : undefined;
  return (request: SeriesRequest) =>
    (!filter?.method || request.method.toUpperCase() === filter.method.toUpperCase()) &&
    (!url || url(request.url)) &&
    statusMatches(request.status, filter?.status);
}

const pathOf = (url: string) => {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
};

const NOT_RECORDED = 'No frame timing in this recording. Older recorders and non-Chromium imports do not capture it.';
const NOT_CAPTURED = 'Replays does not capture this yet.';

function perfSeries(id: SeriesId, source: SeriesSource): ResolvedSeries {
  const track = source.performance;
  const entries = (kind: string) => (track?.entries ?? []).filter((entry) => entry.kind === kind);
  if (id === 'perf.fps') {
    if (!track?.frames?.length) return { id, captured: false, points: [], missing: NOT_RECORDED };
    return {
      id,
      captured: true,
      points: track.frames.map((frame) => ({ at: frame.at, value: Math.round(sampleFps(frame)), label: 'fps' })),
    };
  }
  if (id === 'perf.layout-shifts') {
    if (!track?.supported.includes('layout-shift'))
      return { id, captured: false, points: [], missing: 'Layout shifts were not observed in this browser.' };
    return {
      id,
      captured: true,
      points: (track.layoutShifts ?? []).map((shift) => ({ at: shift.at, value: shift.value, label: 'shift' })),
    };
  }
  const kind = id === 'perf.long-tasks' ? 'long-task' : 'slow-interaction';
  if (!track) return { id, captured: false, points: [], missing: 'This recording has no performance track.' };
  return {
    id,
    captured: true,
    points: entries(kind).map((entry) => ({ at: entry.at, value: Math.round(entry.value), label: entry.eventType ?? 'task' })),
  };
}

/** The points of one series in a recording, filtered; pure and deterministic. */
export function resolveSeries(id: SeriesId, filter: SeriesFilter | undefined, source: SeriesSource): ResolvedSeries {
  if (id === 'perf.memory' || id === 'perf.cpu') return { id, captured: false, points: [], missing: NOT_CAPTURED };
  if (id.startsWith('perf.')) return perfSeries(id, source);
  if (id === 'steps') return { id, captured: true, points: source.steps.map((step) => ({ at: step.at, value: 1, label: step.label })) };
  if (id.startsWith('network.')) {
    const test = requestTest(filter);
    const rows = source.requests.filter((request) => test(request) && (id !== 'network.failed' || request.failed));
    return {
      id,
      captured: true,
      points: rows.map((request) => ({
        at: request.at,
        value: request.duration ?? 1,
        label: `${request.method} ${pathOf(request.url)}${request.status ? ` ${request.status}` : ''}`,
      })),
    };
  }
  const levels = id === 'console.errors' ? ['error'] : id === 'console.warnings' ? ['warn'] : undefined;
  const text = filter?.text ? focusPattern(filter.text) : undefined;
  const rows = source.console.filter((entry) => (!levels || levels.includes(entry.level)) && (!text || text(entry.message)));
  return { id, captured: true, points: rows.map((entry) => ({ at: entry.at, value: 1, label: entry.message })) };
}

/** Points per second, one bucket per `bucket` ms, so a rate chart can draw a line. */
export function rateBuckets(points: readonly SeriesPoint[], duration: number, bucket = 500) {
  const count = Math.max(1, Math.ceil(duration / bucket));
  const values = Array.from({ length: count }, () => 0);
  for (const point of points) {
    const index = Math.min(count - 1, Math.floor(point.at / bucket));
    values[index] = (values[index] ?? 0) + 1000 / bucket;
  }
  return values.map((value, index) => ({ at: index * bucket, value }));
}

/** A counter's value at the playhead: how many so far, the latest reading, or events in the last second. */
export function counterAt(points: readonly SeriesPoint[], agg: 'count' | 'latest' | 'rate', time: number) {
  const before = points.filter((point) => point.at <= time);
  if (agg === 'count') return before.length;
  if (agg === 'rate') return before.filter((point) => point.at > time - 1000).length;
  return before.at(-1)?.value;
}
