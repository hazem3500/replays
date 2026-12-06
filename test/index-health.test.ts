import { describe, expect, it } from 'vitest';

import type { FeedEntry } from '../src/client/index/Feed.tsx';
import { FLAKY_WINDOW, flakyTests, isFlaky, testOutcomes, type TestOutcome } from '../src/client/index/flaky.ts';
import { feedHealth } from '../src/client/index/needs-attention.ts';
import type { ReplaySummary } from '../src/shared/replay.ts';

const DAY = 24 * 60 * 60 * 1000;
const outcome = (test: string, result: 'passed' | 'failed', at: number): TestOutcome => ({ test, result, at });

describe('flaky tests', () => {
  it('calls mixed recent results flaky', () => {
    expect(isFlaky(['passed', 'failed', 'passed'])).toBe(true);
  });

  it('never calls a test that always fails flaky', () => {
    expect(isFlaky(Array.from({ length: 12 }, () => 'failed' as const))).toBe(false);
    expect(isFlaky(['passed', 'passed'])).toBe(false);
    expect(isFlaky([])).toBe(false);
  });

  it('only looks at the latest results', () => {
    const steady = Array.from({ length: FLAKY_WINDOW }, () => 'failed' as const);
    expect(isFlaky([...steady, 'passed'])).toBe(false);
  });

  it('names the flaky tests from outcomes, newest first per test', () => {
    const outcomes = [
      outcome('login', 'passed', 1),
      outcome('login', 'failed', 2),
      outcome('checkout', 'failed', 1),
      outcome('checkout', 'failed', 3),
    ];
    expect(flakyTests(outcomes)).toEqual(['login']);
  });

  it('reads suite runs by label and replays by title, skipping unfinished runs', () => {
    const entries = [
      {
        kind: 'session',
        id: 'a',
        summary: { id: 'a', title: 'Sign up', capturedAt: '2026-12-01T00:00:00Z', consoleErrors: 1, failedRequests: 0 } as ReplaySummary,
      },
      {
        kind: 'suite',
        id: 's',
        suite: {
          id: 's',
          title: 'Nightly',
          createdAt: '2026-12-02T00:00:00Z',
          people: [],
          runDetails: [
            { id: 'r1', label: 'Checkout', status: 'passed', startedAt: '2026-12-02T00:00:00Z' },
            { id: 'r2', label: 'Search', status: 'running', startedAt: '2026-12-02T00:00:00Z' },
          ],
        },
        status: 'Running',
        runs: [],
        hiddenRuns: 0,
        hosts: [],
      },
    ] as unknown as FeedEntry[];
    expect(testOutcomes(entries).map(({ test, result }) => `${test}:${result}`)).toEqual(['Sign up:failed', 'Checkout:passed']);
  });
});

describe('feed health', () => {
  it('counts failing tests by their latest result and the week pass rate', () => {
    const now = 30 * DAY;
    const outcomes = [
      outcome('login', 'failed', now - DAY),
      outcome('login', 'passed', now - 2 * DAY),
      outcome('checkout', 'passed', now - DAY),
      outcome('checkout', 'failed', now - 2 * DAY),
      outcome('search', 'failed', now - 20 * DAY),
    ];
    expect(feedHealth(outcomes, now)).toEqual({ failing: 2, flaky: ['checkout', 'login'], passRate: 50, week: 4 });
  });

  it('has no pass rate without results this week', () => {
    expect(feedHealth([outcome('old', 'passed', 0)], 30 * DAY).passRate).toBeUndefined();
  });
});
