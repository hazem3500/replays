import type { ReplayConsoleEntry } from '../../shared/replay.ts';
import { plural } from '../plural.ts';

/**
 * One compact count on an inspector tab: the whole recording's total in plain ink, then, only when there are some, how
 * many failed (a red dot and its count) and how many are warnings (an amber dot and its count). Every tab reads the
 * same way, so "8" never stands for eight failures. `label` is its spoken form; the badge itself is decorative.
 */
export interface TabBadge {
  value: number;
  failures?: number;
  warnings?: number;
  label: string;
  /** How many of them the suite run marked to look at (src/shared/run-focus.ts); shown as its own accent count. */
  focus?: number;
}

/** The badge with its focus count, spoken after the total: "14 requests, 2 to focus on". */
export function withFocus(base: TabBadge | undefined, focus: number): TabBadge | undefined {
  if (focus <= 0) return base;
  const marked = `${focus} to focus on`;
  // why: Performance counts only slow moments, so a marked fast one still needs a badge to carry its focus count.
  return base ? { ...base, focus, label: `${base.label}, ${marked}` } : { value: 0, focus, label: marked };
}

/** A tab's badge: `total` of `noun`, with its failures and warnings counted beside it (zero counts left out). */
export function tabBadge(
  total: number,
  noun: readonly [string, string],
  problems: { failures?: readonly [number, string]; warnings?: readonly [number, string] } = {},
): TabBadge | undefined {
  if (total === 0) return;
  const [failures = 0, failed = ''] = problems.failures ?? [];
  const [warnings = 0, warned = ''] = problems.warnings ?? [];
  const label = [plural(total, ...noun), failures ? `${failures} ${failed}` : '', warnings ? `${warnings} ${warned}` : '']
    .filter(Boolean)
    .join(', ');
  return { value: total, ...(failures ? { failures } : {}), ...(warnings ? { warnings } : {}), label };
}

export function consoleBadge(entries: readonly ReplayConsoleEntry[]): TabBadge | undefined {
  const errors = entries.filter((entry) => entry.level === 'error').length;
  const warnings = entries.filter((entry) => entry.level === 'warn').length;
  return tabBadge(entries.length, ['entry', 'entries'], {
    failures: [errors, errors === 1 ? 'error' : 'errors'],
    warnings: [warnings, warnings === 1 ? 'warning' : 'warnings'],
  });
}

/** What a tab's badge shows: nothing for zero, the count up to 99, then "99+" so the badge keeps its small size. */
export function badgeText(value: number) {
  if (value <= 0) return;
  return value > 99 ? '99+' : String(value);
}

export function stepsBadge(count: number): TabBadge | undefined {
  return count > 0 ? { value: count, label: plural(count, 'step') } : undefined;
}
