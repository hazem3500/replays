import type { EditTimeline } from '../../shared/edits.ts';
import type { ReplayBundle } from '../../shared/replay.ts';
import { requestPath } from '../format.ts';
import { buildNetworkRows, formatDuration } from './network/model.ts';
import { buildPerformance } from './performance.ts';
import { buildMoments } from './performance/model.ts';

/** A slow moment on the seek bar: where it happened and the line the hover names. */
export interface SlowSpot {
  at: number;
  label: string;
}

/**
 * Slow requests (the Network tab's slow test) and over-budget interactions and long tasks (the Performance tab's moments),
 * in time order. Moments within budget are not slow, so they never mark the bar.
 */
export function slowSpots(bundle: ReplayBundle, timeline?: EditTimeline): SlowSpot[] {
  const requests = buildNetworkRows(bundle, timeline)
    .filter((row) => row.slow)
    .map((row): SlowSpot => ({
      at: row.at,
      label: `Slow request: ${row.entry.method} ${requestPath(row.entry.url)} took ${formatDuration(row.measured ?? 0)}`,
    }));
  const model = buildPerformance(bundle, timeline);
  const moments = buildMoments(model.signals, model.why)
    .filter((moment) => moment.verdict !== 'good')
    .map((moment): SlowSpot => ({
      at: moment.at,
      label: `${moment.kind === 'task' ? 'Slow long task' : `Slow ${moment.label.toLowerCase()}`}: ${formatDuration(moment.value)}`,
    }));
  return [...requests, ...moments].toSorted((a, b) => a.at - b.at);
}
