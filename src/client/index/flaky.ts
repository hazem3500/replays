import type { FeedEntry } from './Feed.tsx';
import { errorTotal } from './feed.ts';

/** How many of a test's latest results decide whether it is flaky. */
export const FLAKY_WINDOW = 10;

export type TestResult = 'passed' | 'failed';

/** One finished result of a test: a suite run, or a standalone replay (failed when it recorded errors). */
export interface TestOutcome {
  test: string;
  result: TestResult;
  at: number;
}

const timeOf = (value: string | undefined) => (value ? Date.parse(value) || 0 : 0);

/**
 * Every finished result on the page, keyed by test name: a suite run by its label (the same test across suites), a
 * standalone replay by its title. Running and partial runs have no result yet and are left out.
 */
export function testOutcomes(entries: readonly FeedEntry[]): TestOutcome[] {
  return entries.flatMap((entry): TestOutcome[] => {
    if (entry.kind === 'session') {
      const test = entry.summary.title?.trim();
      if (!test) return [];
      return [{ test, result: errorTotal(entry.summary) > 0 ? 'failed' : 'passed', at: timeOf(entry.summary.capturedAt) }];
    }
    return entry.suite.runDetails.flatMap((run): TestOutcome[] =>
      run.status === 'passed' || run.status === 'failed'
        ? [{ test: run.label, result: run.status, at: timeOf(run.finishedAt ?? run.startedAt) || timeOf(entry.suite.createdAt) }]
        : [],
    );
  });
}

/**
 * A test is flaky when its latest `FLAKY_WINDOW` results mix passes and failures.
 * invariant: a test that always fails is broken, not flaky; one that always passes is healthy.
 */
export function isFlaky(results: readonly TestResult[]) {
  const recent = results.slice(0, FLAKY_WINDOW);
  return recent.includes('passed') && recent.includes('failed');
}

/** Each test's results, newest first. */
export function resultsByTest(outcomes: readonly TestOutcome[]) {
  const byTest = new Map<string, TestOutcome[]>();
  for (const outcome of outcomes.toSorted((a, b) => b.at - a.at)) {
    const list = byTest.get(outcome.test) ?? [];
    list.push(outcome);
    byTest.set(outcome.test, list);
  }
  return new Map([...byTest].map(([test, list]) => [test, list.map((outcome) => outcome.result)]));
}

/** The names of the flaky tests, in name order. */
export function flakyTests(outcomes: readonly TestOutcome[]) {
  return [...resultsByTest(outcomes)]
    .filter(([, results]) => isFlaky(results))
    .map(([test]) => test)
    .toSorted((a, b) => a.localeCompare(b));
}
