import type { OverviewBetter } from '../../../shared/overview.ts';

/** How a candidate number compares with its baseline: `better` and `worse` need a direction, `changed` has none. */
export type Change = 'better' | 'worse' | 'changed' | 'same';

export const takesOf = (value: number | readonly number[]): readonly number[] => (typeof value === 'number' ? [value] : value);

/** The middle take (the mean of the middle two when even), so one noisy take does not move a row. */
export function median(values: readonly number[]) {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2) return sorted[middle] ?? 0;
  return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

export function changeOf(baseline: number, candidate: number, better: OverviewBetter | undefined): Change {
  if (baseline === candidate) return 'same';
  if (!better) return 'changed';
  return candidate < baseline === (better === 'lower') ? 'better' : 'worse';
}

const NUMBER = new Intl.NumberFormat('en', { maximumFractionDigits: 1 });

export const formatValue = (value: number, unit?: string) => (unit ? `${NUMBER.format(value)} ${unit}` : NUMBER.format(value));

/** "−3 (−33%)", "+120 ms (+8%)" or "No change"; the percentage needs a non-zero baseline. */
export function formatDelta(baseline: number, candidate: number, unit?: string) {
  const delta = candidate - baseline;
  if (delta === 0) return 'No change';
  const sign = delta > 0 ? '+' : '−';
  const amount = `${sign}${formatValue(Math.abs(delta), unit)}`;
  if (baseline === 0) return amount;
  return `${amount} (${sign}${NUMBER.format(Math.round((Math.abs(delta) / Math.abs(baseline)) * 100))}%)`;
}
