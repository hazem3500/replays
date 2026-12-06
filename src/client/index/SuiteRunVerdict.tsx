import { CircleAlertIcon, CircleCheckIcon, CircleDashedIcon, CircleXIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import type { ReviewSuiteIndexRun, SuiteOverallStatus } from '../../shared/review-suite.ts';
import { verdictHeadline } from '../suite/verdict-words.ts';

const ICON = {
  Failed: CircleXIcon,
  Partial: CircleAlertIcon,
  Running: CircleDashedIcon,
  Waiting: CircleDashedIcon,
  Complete: CircleCheckIcon,
} as const;

/**
 * A suite row's outcome in the words the suite page leads with ("1 of 4 failed"), a status icon so it reads without
 * colour, and the run strip after it.
 */
export function SuiteRunVerdict({
  runs,
  status,
  children,
}: {
  runs: readonly Pick<ReviewSuiteIndexRun, 'status'>[];
  status: SuiteOverallStatus;
  children: ReactNode;
}) {
  const Icon = ICON[status];
  return (
    <span className="suite-run-verdict" data-tone={status.toLowerCase()} data-testid="suite-row-verdict">
      <Icon className="suite-run-verdict-icon" aria-hidden="true" />
      <span className="suite-run-verdict-text">{verdictHeadline(runs, status)}</span>
      {children}
    </span>
  );
}
