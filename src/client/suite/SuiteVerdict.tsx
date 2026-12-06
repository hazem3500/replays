import { formatClock } from '../../shared/replay.ts';
import type { ReviewSuiteIndexRun, SuiteOverallStatus } from '../../shared/review-suite.ts';
import './suite-verdict.css';

type VerdictRun = ReviewSuiteIndexRun & { duration?: number };
type Tone = 'failed' | 'partial' | 'running' | 'passed' | 'waiting';

const ERROR_KIND = { console: 'Console error', request: 'Failed request' } as const;
// invariant: the same order the home row's run strip reads in, failures first so the bar opens on the problem.
const ORDER: Record<Tone, number> = { failed: 0, partial: 1, running: 2, waiting: 3, passed: 4 };

/** The verdict in words, matching the home row: "1 of 4 failed", "All 4 passed", "2 of 4 running". */
export function verdictHeadline(runs: ReadonlyArray<Pick<ReviewSuiteIndexRun, 'status'>>, overall: SuiteOverallStatus) {
  const count = (status: string) => runs.filter((run) => run.status === status).length;
  const total = runs.length;
  if (overall === 'Waiting') return 'No runs yet';
  if (overall === 'Failed') return `${count('failed')} of ${total} failed`;
  if (overall === 'Running') return `${count('running')} of ${total} running`;
  if (overall === 'Partial') return `${total - count('passed')} of ${total} unfinished`;
  return total === 1 ? 'Passed' : `All ${total} passed`;
}

/**
 * The suite's verdict above the run list: a headline, one bar segment per run (failures first, each as wide as the
 * run is long), and every failed run with its first error, so the reason a suite failed is read before any run opens.
 */
export function SuiteVerdict({
  runs,
  overall,
  names,
  tone,
  playable,
  onSelect,
}: {
  runs: VerdictRun[];
  overall: SuiteOverallStatus;
  names: string[];
  tone: (run: VerdictRun) => Tone;
  playable: (run: VerdictRun) => string | undefined;
  onSelect: (replayId: string | undefined) => void;
}) {
  const duration = runs.reduce((total, run) => total + (run.duration ?? 0), 0);
  const segments = runs.map((run, index) => ({ run, index, tone: tone(run) })).sort((a, b) => ORDER[a.tone] - ORDER[b.tone]);
  const failures = segments.filter((segment) => segment.tone === 'failed');
  const headline = verdictHeadline(runs, overall);
  const counts = (Object.keys(ORDER) as Tone[])
    .map((key) => [key, segments.filter((segment) => segment.tone === key).length] as const)
    .filter(([, count]) => count > 0)
    .map(([key, count]) => `${count} ${key}`);
  return (
    <section className="suite-verdict" data-tone={overall.toLowerCase()} aria-label="Suite verdict" data-testid="suite-verdict">
      <p className="suite-sidebar-overview">
        <span className="suite-verdict-headline">{headline}</span>
        <span className="suite-sidebar-duration" title="Total recording duration">
          {formatClock(duration)} total
        </span>
      </p>
      {runs.length ? (
        <div className="suite-verdict-bar" role="img" aria-label={counts.join(', ')}>
          {segments.map(({ run, tone: segmentTone }) => (
            <span key={run.id} className="suite-verdict-seg" data-tone={segmentTone} style={{ flexGrow: Math.max(run.duration ?? 0, 1) }} />
          ))}
        </div>
      ) : null}
      {failures.length ? (
        <ul className="suite-verdict-failures" aria-label="Failed runs">
          {failures.map(({ run, index }) => {
            const first = run.replay?.firstError;
            const replayId = playable(run);
            return (
              <li key={run.id}>
                <button type="button" className="suite-verdict-failure" disabled={!replayId} onClick={() => onSelect(replayId)}>
                  <span className="suite-verdict-failure-name">{names[index] ?? run.label}</span>
                  <span className="suite-verdict-failure-error">
                    {first ? `${ERROR_KIND[first.kind]}: ${first.message}` : 'Failed without a recorded error'}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
