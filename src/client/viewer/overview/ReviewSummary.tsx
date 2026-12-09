import { InlineText, ResultBadge, SummaryBlocks } from '../SummaryText.tsx';
import { liftReport, summaryBlocks } from '../summary-markdown.ts';

/**
 * A markdown review summary, folded under one line: the Overview leads with its typed blocks (or the verdict lifted
 * from this summary), so the prose is there for whoever wants the detail and never leads the tab.
 */
export function ReviewSummary({ summary, heading, testId }: { summary: string; heading: string; testId: string }) {
  const report = liftReport(summaryBlocks(summary));
  return (
    <details className="ov-fold ov-review" data-testid={testId}>
      <summary>
        <span>{heading}</span>
        {report.result ? <ResultBadge result={report.result} /> : null}
      </summary>
      {report.checked ? (
        <p className="ov-review-lead">
          <span className="ov-review-lead-label">Checked</span> <InlineText text={report.checked} />
        </p>
      ) : null}
      {report.blocks.length ? <SummaryBlocks blocks={report.blocks} /> : null}
    </details>
  );
}
