import type { ReplayConsoleEntry } from '../../shared/replay.ts';
import { plural } from '../plural.ts';

/**
 * What an inspector tab knows about its track: the whole recording's total, how many failed, and how many the suite
 * run marked to look at. The tab shows at most one of them (see `tabSignal`); the rest is in `label`, which the tab
 * speaks and shows in its hint, so totals stay one hover away instead of crowding the row.
 */
export interface TabBadge {
  value: number;
  failures?: number;
  label: string;
  /** How many of them the suite run marked to look at (src/shared/run-focus.ts). */
  focus?: number;
  /** The total is itself worth seeing (comments people left), so it shows when nothing else does. */
  notable?: true;
}

/** The one count a tab shows, and how: `focus` in accent, `danger` with a red dot, `plain` in neutral ink. */
export interface TabSignal {
  text: string;
  tone: 'focus' | 'danger' | 'plain';
}

/**
 * The one count worth a glance on a tab, or none: what the suite run marked to look at, else what failed, else a
 * total that is notable on its own. invariant: a plain total of a healthy track never shows; the panel has it.
 */
export function tabSignal(badge: TabBadge | undefined): TabSignal | undefined {
  if (!badge) return;
  const focus = badgeText(badge.focus ?? 0);
  if (focus) return { text: focus, tone: 'focus' };
  const failures = badgeText(badge.failures ?? 0);
  if (failures) return { text: failures, tone: 'danger' };
  const total = badge.notable ? badgeText(badge.value) : undefined;
  return total ? { text: total, tone: 'plain' } : undefined;
}

/** The badge with its focus count, spoken after the total: "14 requests, 2 to focus on". */
export function withFocus(base: TabBadge | undefined, focus: number): TabBadge | undefined {
  if (focus <= 0) return base;
  const marked = `${focus} to focus on`;
  // why: Performance counts only slow moments, so a marked fast one still needs a badge to carry its focus count.
  return base ? { ...base, focus, label: `${base.label}, ${marked}` } : { value: 0, focus, label: marked };
}

/** A tab's badge: `total` of `noun`, with its failures counted beside it (left out at zero). */
export function tabBadge(
  total: number,
  noun: readonly [string, string],
  problems: { failures?: readonly [number, string] } = {},
): TabBadge | undefined {
  if (total === 0) return;
  const [failures = 0, failed = ''] = problems.failures ?? [];
  const label = [plural(total, ...noun), failures ? `${failures} ${failed}` : ''].filter(Boolean).join(', ');
  return { value: total, ...(failures ? { failures } : {}), label };
}

export function consoleBadge(entries: readonly ReplayConsoleEntry[]): TabBadge | undefined {
  const errors = entries.filter((entry) => entry.level === 'error').length;
  return tabBadge(entries.length, ['entry', 'entries'], { failures: [errors, errors === 1 ? 'error' : 'errors'] });
}

/** What a tab's badge shows: nothing for zero, the count up to 99, then "99+" so the badge keeps its small size. */
export function badgeText(value: number) {
  if (value <= 0) return;
  return value > 99 ? '99+' : String(value);
}

export function stepsBadge(count: number): TabBadge | undefined {
  return count > 0 ? { value: count, label: plural(count, 'step') } : undefined;
}
