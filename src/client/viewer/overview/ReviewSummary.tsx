import { useId } from 'react';

import { InlineText, ResultBadge, SummaryBlocks } from '../SummaryText.tsx';
import { liftReport, summaryBlocks } from '../summary-markdown.ts';

/** A review summary in full: the verdict beside the heading, what was checked as the lead, then the rest in order. */
export function ReviewSummary({ summary, heading, testId }: { summary: string; heading: string; testId: string }) {
  const id = useId();
  const report = liftReport(summaryBlocks(summary));
  return (
    <section className="ov-review" aria-labelledby={id} data-testid={testId}>
      <div className="ov-review-head">
        <h2 id={id}>{heading}</h2>
        {report.result ? <ResultBadge result={report.result} /> : null}
      </div>
      {report.checked ? (
        <p className="ov-review-lead">
          <span className="ov-review-lead-label">Checked</span> <InlineText text={report.checked} />
        </p>
      ) : null}
      {report.blocks.length ? <SummaryBlocks blocks={report.blocks} /> : null}
    </section>
  );
}
