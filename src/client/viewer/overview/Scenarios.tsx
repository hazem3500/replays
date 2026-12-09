import { useId } from 'react';

import type { OverviewScenarios } from '../../../shared/overview.ts';
import { type Change, changeOf, formatDelta, formatValue, median, takesOf } from './compare.ts';
import { SIDE_NAMES } from './Scorecard.tsx';

interface Side {
  name: string;
  value: number;
  takes: readonly number[];
}

interface Row {
  label: string;
  note?: string | undefined;
  baseline: Side;
  candidate: Side;
  change: Change;
}

function rowsOf(block: OverviewScenarios): Row[] {
  const baselineName = block.baselineLabel ?? SIDE_NAMES.baseline;
  const candidateName = block.candidateLabel ?? SIDE_NAMES.candidate;
  return block.rows.map((row) => {
    const baseline = { name: baselineName, takes: takesOf(row.baseline), value: median(takesOf(row.baseline)) };
    const candidate = { name: candidateName, takes: takesOf(row.candidate), value: median(takesOf(row.candidate)) };
    return { label: row.label, note: row.note, baseline, candidate, change: changeOf(baseline.value, candidate.value, block.better) };
  });
}

function Bar({ side, top, tone }: { side: Side; top: number; tone: 'baseline' | 'candidate' }) {
  const width = top > 0 ? Math.max(2, (Math.abs(side.value) / top) * 100) : 0;
  return (
    <div className="ov-bar" data-side={tone}>
      <span className="ov-bar-name">{side.name}</span>
      <span className="ov-bar-track" aria-hidden>
        <span style={{ width: `${width}%` }} />
      </span>
      <span className="ov-bar-value">
        {formatValue(side.value)}
        {side.takes.length > 1 ? <span className="ov-takes"> {side.takes.map((take) => formatValue(take)).join(' · ')}</span> : null}
      </span>
    </div>
  );
}

function Scenario({ row, top }: { row: Row; top: number }) {
  return (
    <li className="ov-scenario" data-change={row.change}>
      <div className="ov-scenario-head">
        <span className="ov-heading">{row.label}</span>
        <span className="ov-delta" data-change={row.change}>
          {formatDelta(row.baseline.value, row.candidate.value)}
        </span>
      </div>
      <Bar side={row.baseline} top={top} tone="baseline" />
      <Bar side={row.candidate} top={top} tone="candidate" />
      {row.note ? <p className="ov-detail">{row.note}</p> : null}
    </li>
  );
}

/**
 * Every scenario's result on both sides, as bars on one scale: the median of the takes, with each take beside it.
 * Rows that changed come first and stay open; the unchanged ones fold away behind one line.
 */
export function Scenarios({ block }: { block: OverviewScenarios }) {
  const id = useId();
  const rows = rowsOf(block);
  const top = Math.max(0, ...rows.flatMap((row) => [Math.abs(row.baseline.value), Math.abs(row.candidate.value)]));
  const changed = rows.filter((row) => row.change !== 'same');
  const same = rows.filter((row) => row.change === 'same');
  const title = block.title ?? 'Scenarios';
  return (
    <section className="ov-card" aria-labelledby={id} data-testid="overview-scenarios">
      <h3 id={id} className="ov-card-title">
        {block.unit ? `${title} · ${block.unit}` : title}
      </h3>
      {changed.length ? (
        <ul className="ov-scenarios">
          {changed.map((row) => (
            <Scenario key={row.label} row={row} top={top} />
          ))}
        </ul>
      ) : null}
      {same.length ? (
        <details className="ov-fold">
          <summary>{same.length === 1 ? '1 scenario unchanged' : `${same.length} scenarios unchanged`}</summary>
          <ul className="ov-scenarios">
            {same.map((row) => (
              <Scenario key={row.label} row={row} top={top} />
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
