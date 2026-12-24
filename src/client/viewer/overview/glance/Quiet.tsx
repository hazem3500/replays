import { currentTab } from '../../../../shared/views.ts';
import { useApplyFilters } from '../../carried-filters.ts';
import { isInspectorTab, useViewer } from '../../context.ts';
import { formatValue } from '../compare.ts';
import { guideFilters } from '../guide-step.ts';
import type { QuietRow } from './hero.ts';

const TAB_NAMES = { network: 'Network', console: 'Console' } as const;

const STRINGS = {
  both: 'in both recordings',
  every: 'in every recording',
  early: 'before counting starts',
  same: 'the same ones',
  line: (label: string, count: string, where: string, why: string) => `${label}: ${count} ${where}, ${why}`,
  show: (tab: string) => `Show in ${tab}`,
};

/**
 * Failures every recording shares, said once and quietly: they are real, but they are not what changed, so they do
 * not get a red number. The line opens the list filtered to them.
 */
export function QuietLines({ rows, sides }: { rows: readonly QuietRow[]; sides: number }) {
  const { setTab } = useViewer();
  const applyFilters = useApplyFilters();
  if (!rows.length) return null;
  const open = (row: QuietRow) => {
    if (!row.opens) return;
    applyFilters(guideFilters({ title: row.label, ...row.opens }));
    const tab = currentTab(row.opens.tab);
    if (isInspectorTab(tab)) setTab(tab);
  };
  const where = sides === 2 ? STRINGS.both : STRINGS.every;
  const text = (row: QuietRow) => STRINGS.line(row.label, formatValue(row.count), where, row.early ? STRINGS.early : STRINGS.same);
  return (
    <ul className="gl-quiet" data-testid="glance-quiet">
      {rows.map((row) => (
        <li key={row.id}>
          <span title={text(row)}>{text(row)}</span>
          {row.opens ? (
            <button type="button" className="gl-link" onClick={() => open(row)}>
              {STRINGS.show(TAB_NAMES[row.opens.tab])}
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
