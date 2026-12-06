import { isFailedRequest, type ReplayNetworkEntry } from '../../../shared/replay.ts';

/** Bins per 100 px of track: fine enough to place a burst, coarse enough to read as a band. */
const BINS_PER_100PX = 12;
const MIN_BINS = 8;
const MAX_BINS = 120;
export function binCount(width: number) {
  return Math.max(MIN_BINS, Math.min(MAX_BINS, Math.round((width / 100) * BINS_PER_100PX)));
}

function binOf(at: number, duration: number, bins: number) {
  if (duration <= 0) return 0;
  return Math.min(bins - 1, Math.max(0, Math.floor((at / duration) * bins)));
}

/**
 * One red tick per error at its own time (x in px along the track), with errors closer than `gap` px merged into the
 * first, so a burst reads as one firm tick rather than a smear. Sorted by time.
 */
export function errorTicks(errorTimes: readonly number[], duration: number, width: number, gap = 4) {
  if (duration <= 0 || width <= 0) return [];
  const ticks: { x: number; count: number }[] = [];
  for (const at of [...errorTimes].sort((left, right) => left - right)) {
    const x = Math.min(width, Math.max(0, (at / duration) * width));
    const last = ticks.at(-1);
    if (last && x - last.x < gap) last.count++;
    else ticks.push({ x, count: 1 });
  }
  return ticks;
}

/** Requests in flight per bin (a request spans every bin its duration touches), and how many of them failed. */
export function networkLoad(
  entries: readonly Pick<ReplayNetworkEntry, 'at' | 'duration' | 'status' | 'statusText'>[],
  duration: number,
  bins: number,
) {
  const load = Array.from({ length: bins }, () => 0);
  const failed = Array.from({ length: bins }, () => 0);
  if (bins <= 0) return { load, failed };
  for (const entry of entries) {
    const from = binOf(entry.at, duration, bins);
    const to = binOf(entry.at + Math.max(0, entry.duration), duration, bins);
    const bad = isFailedRequest(entry);
    for (let index = from; index <= to; index++) {
      load[index] = (load[index] ?? 0) + 1;
      if (bad) failed[index] = (failed[index] ?? 0) + 1;
    }
  }
  return { load, failed };
}

/**
 * The network histogram: one bar per busy bin, its height the square root of the bin's share of the peak (so one
 * request still reads next to a burst of ten), never under 2 px; `failed` is the red top share of the bar.
 */
export function histogramBars(load: readonly number[], failed: readonly number[], width: number, height: number) {
  const peak = Math.max(0, ...load);
  if (load.length === 0 || peak <= 0 || width <= 0) return [];
  const step = width / load.length;
  return load.flatMap((count, index) => {
    if (count <= 0) return [];
    const barHeight = Math.max(2, Math.round(Math.sqrt(count / peak) * height));
    const bad = failed[index] ?? 0;
    return [
      {
        x: Number((index * step).toFixed(2)),
        width: Number(Math.max(1, step - 1).toFixed(2)),
        height: barHeight,
        failedHeight: bad > 0 ? Math.max(2, Math.round((bad / count) * barHeight)) : 0,
      },
    ];
  });
}

const counted = (value: number, one: string) => `${value} ${one}${value === 1 ? '' : 's'}`;

/** "2 errors and 1 failed request in this run": what the red band and the sparkline show, for a screen reader. */
export function evidenceText(errors: number, failed: number): string {
  if (!errors && !failed) return 'No errors or failed requests in this run';
  return `${counted(errors, 'error')} and ${counted(failed, 'failed request')} in this run`;
}
