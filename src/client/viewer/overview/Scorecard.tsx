import type { OverviewScorecard } from '../../../shared/overview.ts';
import { changeOf, formatDelta, formatValue } from './compare.ts';

export const SIDE_NAMES = { baseline: 'Baseline', candidate: 'This run' } as const;

/** What changed, as numbers: one row per metric, both sides and the change, coloured when the spec says which way is better. */
export function Scorecard({ block }: { block: OverviewScorecard }) {
  return (
    <section className="ov-card" data-testid="overview-scorecard">
      <table className="ov-scorecard">
        <caption>{block.title ?? 'What changed'}</caption>
        <thead>
          <tr>
            <th scope="col">Metric</th>
            <th scope="col">{block.baselineLabel ?? SIDE_NAMES.baseline}</th>
            <th scope="col">{block.candidateLabel ?? SIDE_NAMES.candidate}</th>
            <th scope="col">Change</th>
          </tr>
        </thead>
        <tbody>
          {block.rows.map((row) => (
            <tr key={row.label}>
              <th scope="row">{row.label}</th>
              <td>{formatValue(row.baseline, row.unit)}</td>
              <td className="ov-strong">{formatValue(row.candidate, row.unit)}</td>
              <td>
                <span className="ov-delta" data-change={changeOf(row.baseline, row.candidate, row.better)}>
                  {formatDelta(row.baseline, row.candidate, row.unit)}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
