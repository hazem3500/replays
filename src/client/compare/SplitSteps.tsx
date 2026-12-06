import type { ReactNode } from 'react';

import { AnimatedIcon } from '@/components/animated-icon.tsx';
import type { alignedSteps } from './diverge.ts';

/** Matching rows shown before the split, and rows shown after it. */
const CONTEXT_BEFORE = 1;
const CONTEXT_AFTER = 1;

type Row = ReturnType<typeof alignedSteps>[number];
type Names = { focus: string; other: string };
/** What each run did at the split (the request or log line), for a split row whose step names match. */
type Moments = { focus?: string | undefined; other?: string | undefined };

/**
 * The one-line split banner: "Runs split at step 4, Apply coupon", folded by default so the stages keep the room.
 * Opening it shows what each run did there and both runs' steps around the split.
 */
export function SplitBanner({ lead, detail, children }: { lead: string; detail: string; children?: ReactNode }) {
  return (
    <details className="compare-divergence" data-testid="compare-divergence">
      <summary className="compare-divergence-line">
        <strong className="compare-divergence-lead">{lead}</strong>
        <span className="compare-divergence-more">
          Details
          <AnimatedIcon name="chevron-down" size={14} />
        </span>
      </summary>
      <p className="compare-divergence-detail">{detail}</p>
      {children}
    </details>
  );
}

function cell(text: string | undefined) {
  return text ?? <span className="split-steps-ended">Ended</span>;
}

/** At the split row, identical step names give way to what each run did there, so the changed cells carry the difference. */
function splitCells(row: Row, moments: Moments) {
  if (row.state !== 'split' || row.focus !== row.other) return { focus: row.focus, other: row.other };
  return { focus: moments.focus ?? row.focus, other: moments.other ?? row.other };
}

function StepRow({ row, moments }: { row: Row; moments: Moments }) {
  const shown = splitCells(row, moments);
  const changed = shown.focus !== shown.other;
  return (
    <tr data-state={row.state}>
      <th scope="row" className="split-steps-num">
        {row.index + 1}
      </th>
      <td data-changed={changed || undefined}>{cell(shown.focus)}</td>
      <td data-changed={changed || undefined}>{cell(shown.other)}</td>
    </tr>
  );
}

/**
 * Both runs' steps in two aligned columns around where they part: one matching step before it, the split row with
 * the cells that differ marked, and a step after it. A table, so a screen reader reads each row as "step, this run, that run".
 */
export function SplitSteps({ rows, names, moments }: { rows: readonly Row[]; names: Names; moments: Moments }) {
  const at = rows.findIndex((row) => row.state === 'split');
  if (at < 0) return null;
  const shown = rows.slice(Math.max(0, at - CONTEXT_BEFORE), at + CONTEXT_AFTER + 1);
  return (
    <table className="split-steps" data-testid="split-steps">
      <caption className="sr-only">Steps of both runs, side by side, around where they split</caption>
      <thead>
        <tr>
          <th scope="col" className="split-steps-num">
            <span className="sr-only">Step</span>
          </th>
          <th scope="col">{names.focus}</th>
          <th scope="col">{names.other}</th>
        </tr>
      </thead>
      <tbody>
        {shown.map((row) => (
          <StepRow key={row.index} row={row} moments={moments} />
        ))}
      </tbody>
    </table>
  );
}
