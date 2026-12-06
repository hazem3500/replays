import type { FeedEntry } from './Feed.tsx';
import { testOutcomes } from './flaky.ts';
import { feedHealth } from './needs-attention.ts';
import './health.css';

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/**
 * Home's first answer, above the list: how many tests fail right now, which ones flip between passing and failing, and
 * the share of the last 7 days' results that passed. Hidden when the page has no test results to count.
 */
export function HealthStrip({ entries }: { entries: readonly FeedEntry[] }) {
  const outcomes = testOutcomes(entries);
  if (!outcomes.length) return null;
  // why: counted up to the newest result, not the wall clock, so the server and the browser render the same numbers.
  const health = feedHealth(outcomes, Math.max(...outcomes.map((outcome) => outcome.at)));
  const flakyNames = health.flaky.join(', ');
  return (
    <section className="health-strip" aria-label="Test health" data-testid="health-strip">
      <div className="health-stat" data-tone={health.failing ? 'failed' : 'passed'}>
        <span className="health-label">Failing now</span>
        <span className="health-value">{health.failing}</span>
        <span className="health-note">
          {health.failing ? `${plural(health.failing, 'test')} broke on the last run` : 'Every test passed last time'}
        </span>
      </div>
      <div className="health-stat" data-tone={health.flaky.length ? 'partial' : 'passed'}>
        <span className="health-label">Flaky</span>
        <span className="health-value">{health.flaky.length}</span>
        <span className="health-note" title={flakyNames || undefined}>
          {health.flaky.length ? flakyNames : 'No test flips between pass and fail'}
        </span>
      </div>
      <div className="health-stat" data-tone={health.passRate === undefined || health.passRate >= 90 ? 'passed' : 'failed'}>
        <span className="health-label">Pass rate, 7 days</span>
        <span className="health-value">{health.passRate === undefined ? 'None' : `${health.passRate}%`}</span>
        <span className="health-note">{plural(health.week, 'result')}</span>
      </div>
    </section>
  );
}
