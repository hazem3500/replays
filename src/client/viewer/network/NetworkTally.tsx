import { usePanelSearch } from '../carried-filters.ts';
import type { StatusFilter } from './model.ts';
import { NetworkSearch } from './NetworkToolbar.tsx';

const STRINGS = {
  requests: (shown: number, total: number) => `${shown === total ? '' : `${shown} of `}${total} ${total === 1 ? 'request' : 'requests'}`,
};

const TALLIED: ReadonlyArray<{ id: Exclude<StatusFilter, 'all'>; label: string }> = [
  { id: 'focus', label: 'to focus on' },
  { id: 'failed', label: 'failed' },
  { id: 'slow', label: 'slow' },
  { id: 'pending', label: 'no response' },
];

/**
 * A compare column's toolbar row when another column already holds the shared filters (SplitPanels.tsx): this
 * recording's own counts, read only, at the toolbar's height so both tables start on the same line.
 */
export function NetworkTally({
  counts,
  shown,
  text,
  onText,
}: {
  counts: Readonly<Record<StatusFilter, number>>;
  shown: number;
  /** The shared search: open in one column, it is open with the same text in every column. */
  text: string;
  onText: (text: string) => void;
}) {
  const search = usePanelSearch('network', text);
  return (
    <div className="np-toolbar np-tally" data-testid="network-tally" data-searching={search.state !== 'closed' || undefined}>
      <p className="np-tally-list">
        <span className="np-tally-item">{STRINGS.requests(shown, counts.all)}</span>
        {TALLIED.filter((item) => counts[item.id] > 0).map((item) => (
          <span key={item.id} className="np-tally-item" data-status={item.id}>
            <span className="np-dot" data-status={item.id} aria-hidden="true" />
            {counts[item.id]} {item.label}
          </span>
        ))}
      </p>
      <span className="np-spacer" />
      <NetworkSearch search={search} text={text} onText={onText} />
    </div>
  );
}
