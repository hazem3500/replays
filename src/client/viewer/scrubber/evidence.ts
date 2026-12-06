import { isFailedRequest, type ReplayNetworkEntry } from '../../../shared/replay.ts';

/** Bins per 100 px of track: fine enough to place a burst, coarse enough to read as a band. */
const BINS_PER_100PX = 12;
const MIN_BINS = 8;
const MAX_BINS = 120;
/** An error warms its own bin fully and its neighbours by this share, so a lone error reads as a short glow, not a hairline. */
const SPREAD = 0.35;

export function binCount(width: number) {
  return Math.max(MIN_BINS, Math.min(MAX_BINS, Math.round((width / 100) * BINS_PER_100PX)));
}

function binOf(at: number, duration: number, bins: number) {
  if (duration <= 0) return 0;
  return Math.min(bins - 1, Math.max(0, Math.floor((at / duration) * bins)));
}

/**
 * The error heat band: per bin, 0 (quiet) to 1 (the hottest stretch of the run). Each error adds 1 to its bin and
 * SPREAD to each neighbour, then the band is scaled to its own peak, so a run with one error and a run with fifty
 * both show where it was worst. No errors gives all zeros.
 */
export function errorHeat(errorTimes: readonly number[], duration: number, bins: number) {
  const heat = Array.from({ length: bins }, () => 0);
  if (bins <= 0) return heat;
  for (const at of errorTimes) {
    const index = binOf(at, duration, bins);
    heat[index] = (heat[index] ?? 0) + 1;
    if (index > 0) heat[index - 1] = (heat[index - 1] ?? 0) + SPREAD;
    if (index < bins - 1) heat[index + 1] = (heat[index + 1] ?? 0) + SPREAD;
  }
  const peak = Math.max(0, ...heat);
  return peak > 0 ? heat.map((value) => value / peak) : heat;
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
 * An SVG path for a filled sparkline of `values` in a `width` x `height` box (baseline at the bottom), scaled to the
 * peak. Empty or all-zero input gives '' so nothing is drawn.
 */
export function sparklinePath(values: readonly number[], width: number, height: number) {
  const peak = Math.max(0, ...values);
  if (values.length === 0 || peak <= 0 || width <= 0) return '';
  const step = width / values.length;
  const y = (value: number) => Number((height - (value / peak) * height).toFixed(2));
  const points = values.flatMap((value, index) => [
    `L${Number((index * step).toFixed(2))} ${y(value)}`,
    `L${Number(((index + 1) * step).toFixed(2))} ${y(value)}`,
  ]);
  return `M0 ${height} ${points.join(' ')} L${Number(width.toFixed(2))} ${height} Z`;
}

const counted = (value: number, one: string) => `${value} ${one}${value === 1 ? '' : 's'}`;

/** "2 errors and 1 failed request in this run": what the red band and the sparkline show, for a screen reader. */
export function evidenceText(errors: number, failed: number): string {
  if (!errors && !failed) return 'No errors or failed requests in this run';
  return `${counted(errors, 'error')} and ${counted(failed, 'failed request')} in this run`;
}
