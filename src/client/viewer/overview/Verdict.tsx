import { useId } from 'react';

import type { OverviewResult } from '../../../shared/overview.ts';

const RESULT_NAMES: Readonly<Record<OverviewResult, string>> = { pass: 'Pass', fail: 'Fail', partial: 'Partial' };

/** The answer first: pass, fail or partial, one line on why, and an optional second line. */
export function Verdict({
  result,
  label,
  title,
  detail,
}: {
  result: OverviewResult;
  label?: string | undefined;
  title: string;
  detail?: string | undefined;
}) {
  const id = useId();
  return (
    <section className="ov-verdict" data-tone={result} aria-labelledby={id} data-testid="overview-verdict">
      <span className="ov-verdict-pill">{label ?? RESULT_NAMES[result]}</span>
      <div className="ov-verdict-body">
        <h2 id={id}>{title}</h2>
        {detail ? <p>{detail}</p> : null}
      </div>
    </section>
  );
}
