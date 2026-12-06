import type { alignedSteps } from './diverge.ts';

/** Matching rows shown before the split, and rows shown after it. */
const CONTEXT_BEFORE = 2;
const CONTEXT_AFTER = 1;

/**
 * Both runs' steps in two aligned columns around where they part: the matching steps before it in quiet type, the
 * split row marked, and a step after it. A table, so a screen reader reads each row as "step, this run, that run".
 */
export function SplitSteps({ rows, names }: { rows: ReturnType<typeof alignedSteps>; names: { focus: string; other: string } }) {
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
          <tr key={row.index} data-state={row.state}>
            <th scope="row" className="split-steps-num">
              {row.index + 1}
            </th>
            <td>{row.focus ?? <span className="split-steps-ended">Ended</span>}</td>
            <td>{row.other ?? <span className="split-steps-ended">Ended</span>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
