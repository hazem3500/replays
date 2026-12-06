import type { FeedEntry } from './Feed.tsx';
import { errorTotal } from './feed.ts';
import { flakyTests, resultsByTest, type TestOutcome } from './flaky.ts';

/** At most this many rows lead the feed under "Needs attention"; older failures stay in their day group. */
export const ATTENTION_LIMIT = 5;

/** The group key the feed's styles hang the status edge on (feed-layout.ts). */
export const ATTENTION_KEY = 'attention';

const timeOf = (entry: FeedEntry) => Date.parse(entry.kind === 'session' ? entry.summary.capturedAt : entry.suite.createdAt) || 0;

/** A replay that recorded errors, or a suite whose latest result failed. */
export function needsAttention(entry: FeedEntry) {
  return entry.kind === 'session' ? errorTotal(entry.summary) > 0 : entry.status === 'Failed';
}

/**
 * The feed's "Needs attention" lead: the newest `limit` failures, newest first, and everything else in its given
 * order. why: home answers "what needs me?" before "what happened today?".
 */
export function splitAttention(entries: readonly FeedEntry[], limit = ATTENTION_LIMIT) {
  const attention = entries
    .filter(needsAttention)
    .toSorted((a, b) => timeOf(b) - timeOf(a))
    .slice(0, limit);
  const lead = new Set(attention);
  return { attention, rest: entries.filter((entry) => !lead.has(entry)) };
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export interface FeedHealth {
  /** Tests whose latest result failed. */
  failing: number;
  flaky: string[];
  /** Whole-number percent of results in the last 7 days that passed; undefined without any. */
  passRate: number | undefined;
  /** Results the pass rate counts. */
  week: number;
}

/** The home health strip's numbers: what is broken now, what flips, and how the week went. */
export function feedHealth(outcomes: readonly TestOutcome[], now: number): FeedHealth {
  const latest = [...resultsByTest(outcomes).values()].map((results) => results[0]);
  const week = outcomes.filter((outcome) => now - outcome.at <= WEEK_MS && outcome.at <= now);
  const passed = week.filter((outcome) => outcome.result === 'passed').length;
  return {
    failing: latest.filter((result) => result === 'failed').length,
    flaky: flakyTests(outcomes),
    passRate: week.length ? Math.round((passed / week.length) * 100) : undefined,
    week: week.length,
  };
}
