import { formatClock } from '../../shared/replay.ts';
import type { ReviewSuiteIndexRun } from '../../shared/review-suite.ts';
import type { PaletteSection } from '../palette/store.ts';
import { playableReplayId } from './runs.ts';

const STATUS: Record<ReviewSuiteIndexRun['status'], string> = {
  failed: 'Failed',
  passed: 'Passed',
  running: 'Running',
  partial: 'Partial',
};

/**
 * "Runs in this suite": every run with a recording, in suite order, so "checkout" or "failed" jumps straight to it. The
 * run on screen is left out; a run without a recording has nothing to open.
 */
export function suiteRunsSection(
  runs: ReadonlyArray<ReviewSuiteIndexRun & { duration?: number }>,
  detailed: boolean,
  current: string | undefined,
  open: (replayId: string) => void,
): PaletteSection {
  const items = runs.flatMap((run) => {
    const replayId = playableReplayId(run, detailed);
    if (!replayId || replayId === current) return [];
    const errors = run.replay ? run.replay.consoleErrors + run.replay.failedRequests : 0;
    return [
      {
        id: `run-${run.id}`,
        label: run.label,
        detail: errors ? `${STATUS[run.status]}, ${errors} ${errors === 1 ? 'error' : 'errors'}` : STATUS[run.status],
        ...(run.duration === undefined ? {} : { time: formatClock(run.duration) }),
        keywords: [`run ${run.sequence}`, run.group].filter(Boolean).join(' '),
        run: () => open(replayId),
      },
    ];
  });
  return { title: 'Runs in this suite', items };
}
