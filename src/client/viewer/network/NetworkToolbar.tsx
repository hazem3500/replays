import { usePanelSearchMotion } from '../../hooks/use-panel-search-motion.ts';
import { InspectorSearch } from '../ComparisonControls.tsx';
import { type KeyboardEvent as ReactKeyboardEvent, useRef } from 'react';

import { formatClock } from '../../../shared/replay.ts';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu.tsx';

import { usePanelSearch } from '../carried-filters.ts';
import { ResultAnnouncement } from '../comparison-column.tsx';
import { useTimelineCollapse } from '../ribbon-collapse.ts';
import { AnimatedIcon } from '@/components/animated-icon.tsx';
import { type NetworkFilter, REQUEST_TYPES, type RequestType, STATUS_CLASSES, type StatusFilter } from './model.ts';

const STATUS_CHIPS: ReadonlyArray<{ id: StatusFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'focus', label: 'Focus' },
  { id: 'failed', label: 'Failed' },
  { id: 'slow', label: 'Slow' },
  { id: 'pending', label: 'No response' },
  { id: '2xx', label: '2xx' },
  { id: '3xx', label: '3xx' },
  { id: '4xx', label: '4xx' },
  { id: '5xx', label: '5xx' },
];

const isStatusClass = (id: StatusFilter) => STATUS_CLASSES.some((name) => name === id);

const TYPE_LABELS: Readonly<Record<RequestType | 'all', string>> = {
  all: 'All types',
  document: 'Documents',
  fetch: 'Fetch and XHR',
  script: 'Scripts',
  stylesheet: 'Stylesheets',
  image: 'Images',
  font: 'Fonts',
  other: 'Other',
};

const STRINGS = {
  status: 'Show requests',
  type: 'Request type',
  search: 'Search requests',
  showTimeline: 'Show timeline',
  hideTimeline: 'Hide timeline',
  closeSearch: 'Close search',
  placeholder: 'URL, method or status',
  everyReplay: 'Every replay: URL, method or status',
  clearRange: (from: number, to: number) => `Show all times, not only ${formatClock(from)} to ${formatClock(to)}`,
  range: (from: number, to: number) => `${formatClock(from)} to ${formatClock(to)}`,
  shown: (shown: number) => `${shown} ${shown === 1 ? 'request' : 'requests'}`,
  slowHint: 'Took 500 ms or longer',
  focusHint: 'What this run marked to look at',
  pendingHint: 'No response recorded: a redirect hop, or still in flight when capture stopped',
};

const HINTS: Partial<Record<StatusFilter, string>> = { focus: STRINGS.focusHint, slow: STRINGS.slowHint, pending: STRINGS.pendingHint };

/** Keys typed in the toolbar stay out of the player's shortcuts (space, arrows). */
const keepKeys = (event: ReactKeyboardEvent<HTMLElement>) => {
  if ([' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) event.stopPropagation();
};

/**
 * One row: the status chips are the filters and the summary at once (All 300 · Failed 6 · Slow 1), so issues are the
 * first thing read; a type menu; search opens in place of the chips instead of adding a row.
 */
export function NetworkToolbar({
  counts,
  types,
  filter,
  shown,
  onFilter,
  focusChip = false,
  comparison = false,
  announce,
}: {
  counts: Readonly<Record<StatusFilter, number>>;
  types: ReadonlyArray<{ type: RequestType; count: number }>;
  filter: NetworkFilter;
  /** Rows left after filtering. */
  shown: number;
  onFilter: (next: NetworkFilter) => void;
  /** Keeps Focus on show at 0: another compared run has markers this one does not match. */
  focusChip?: boolean;
  comparison?: boolean;
  /** Comparison: the totals the shared toolbar reads out, since the columns do not. */
  announce?: { total: number; replays: number } | undefined;
}) {
  const search = usePanelSearch('network', filter.text);
  const searching = search.state !== 'closed';
  return (
    <div className="np-toolbar" data-testid="network-toolbar" data-searching={searching || undefined}>
      <StatusChips counts={counts} value={filter.status} onChange={(status) => onFilter({ ...filter, status })} focusChip={focusChip} />
      {filter.range ? (
        <button
          type="button"
          className="np-chip np-range"
          aria-label={STRINGS.clearRange(filter.range.from, filter.range.to)}
          onClick={() => onFilter({ ...filter, range: undefined })}
          onKeyDown={keepKeys}
        >
          {STRINGS.range(filter.range.from, filter.range.to)}
          <AnimatedIcon name="x" />
        </button>
      ) : null}
      <span className="np-spacer" />
      {comparison || shown === counts.all ? null : (
        <span className="np-shown" aria-live="polite">
          {STRINGS.shown(shown)}
        </span>
      )}
      <TypeMenu types={types} value={filter.type} onChange={(type) => onFilter({ ...filter, type })} />
      {comparison || filter.preflight !== undefined ? (
        <button
          type="button"
          className="np-chip"
          aria-pressed={filter.preflight === false}
          onClick={() => onFilter({ ...filter, preflight: filter.preflight === false ? undefined : false })}
        >
          Hide preflight
        </button>
      ) : null}
      {comparison && announce ? (
        <ResultAnnouncement shown={shown} total={announce.total} replays={announce.replays} unit="requests" />
      ) : null}
      <TimelineButton />
      {comparison ? (
        <InspectorSearch
          text={filter.text}
          onText={(text) => onFilter({ ...filter, text })}
          label={STRINGS.search}
          placeholder={STRINGS.everyReplay}
        />
      ) : (
        <NetworkSearch search={search} text={filter.text} onText={(text) => onFilter({ ...filter, text })} />
      )}
    </div>
  );
}

/** Shows or hides the timeline above the table, remembered for this tab. */
function TimelineButton() {
  const [hidden, toggle] = useTimelineCollapse('network');
  const label = hidden ? STRINGS.showTimeline : STRINGS.hideTimeline;
  return (
    <button
      type="button"
      className="np-icon"
      aria-label={label}
      title={label}
      aria-pressed={!hidden}
      aria-controls={hidden ? undefined : 'network-timeline-plot'}
      data-testid="network-timeline-toggle"
      onClick={toggle}
      onKeyDown={keepKeys}
    >
      <AnimatedIcon name="chart-column" />
    </button>
  );
}

/** The search button, or the open field in its place; Escape or its close button clears the search. */
export function NetworkSearch({
  search,
  text,
  onText,
}: {
  search: ReturnType<typeof usePanelSearch>;
  text: string;
  onText: (text: string) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => {
    onText('');
    search.close();
    requestAnimationFrame(() => trigger.current?.focus());
  };
  if (search.state !== 'closed') return <SearchField text={text} onText={onText} onClose={close} restored={search.state === 'restored'} />;
  return (
    <button
      ref={trigger}
      type="button"
      className="np-icon"
      aria-label={STRINGS.search}
      data-active={text ? '' : undefined}
      data-testid="network-search-toggle"
      onClick={search.open}
      onKeyDown={keepKeys}
    >
      <AnimatedIcon name="search" />
    </button>
  );
}

function SearchField({
  text,
  onText,
  onClose,
  restored,
}: {
  text: string;
  onText: (text: string) => void;
  onClose: () => void;
  restored: boolean;
}) {
  const ref = usePanelSearchMotion(!restored);
  return (
    <label ref={ref} className="np-search">
      <AnimatedIcon name="search" />
      <span className="visually-hidden">{STRINGS.search}</span>
      <input
        type="search"
        aria-label={STRINGS.search}
        // oxlint-disable-next-line jsx-a11y/no-autofocus -- why: the field appears because its button was pressed; focus belongs there.
        autoFocus={!restored}
        placeholder={STRINGS.placeholder}
        value={text}
        onChange={(event) => onText(event.target.value)}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === 'Escape') onClose();
        }}
      />
      <button type="button" className="np-icon" aria-label={STRINGS.closeSearch} onClick={onClose} onKeyDown={keepKeys}>
        <AnimatedIcon name="x" />
      </button>
    </label>
  );
}

function StatusChips({
  counts,
  value,
  onChange,
  focusChip,
}: {
  counts: Readonly<Record<StatusFilter, number>>;
  value: StatusFilter;
  onChange: (status: StatusFilter) => void;
  focusChip: boolean;
}) {
  return (
    <div className="np-chips" role="group" aria-label={STRINGS.status}>
      {STATUS_CHIPS.filter(
        (chip) => chip.id === 'all' || counts[chip.id] > 0 || chip.id === value || (chip.id === 'focus' && focusChip),
      ).map((chip) => (
        <button
          key={chip.id}
          type="button"
          className="np-chip"
          data-status={chip.id}
          data-testid={`network-status-${chip.id}`}
          aria-pressed={value === chip.id}
          title={HINTS[chip.id]}
          // why: pressing the active filter again goes back to every request, as a toggle would.
          onClick={() => onChange(value === chip.id ? 'all' : chip.id)}
          onKeyDown={keepKeys}
        >
          {chip.id === 'all' || isStatusClass(chip.id) ? null : <span className="np-dot" data-status={chip.id} aria-hidden="true" />}
          {chip.id === 'all' ? chip.label : <span className="np-chip-label">{chip.label}</span>}
          <span className="np-chip-count">{counts[chip.id]}</span>
        </button>
      ))}
    </div>
  );
}

const isTypeFilter = (value: string): value is RequestType | 'all' => value === 'all' || REQUEST_TYPES.some((type) => type === value);

function TypeMenu({
  types,
  value,
  onChange,
}: {
  types: ReadonlyArray<{ type: RequestType; count: number }>;
  value: RequestType | 'all';
  onChange: (type: RequestType | 'all') => void;
}) {
  if (types.length < 2 && value === 'all') return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="np-type"
        aria-label={`${STRINGS.type}: ${TYPE_LABELS[value]}`}
        data-testid="network-type"
        onKeyDown={keepKeys}
      >
        {TYPE_LABELS[value]}
        <AnimatedIcon name="chevron-down" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-44">
        <DropdownMenuRadioGroup value={value} onValueChange={(next: string) => onChange(isTypeFilter(next) ? next : 'all')}>
          <DropdownMenuRadioItem value="all" closeOnClick className="pointer-coarse:min-h-10">
            {TYPE_LABELS.all}
          </DropdownMenuRadioItem>
          {types.map(({ type, count }) => (
            <DropdownMenuRadioItem key={type} value={type} closeOnClick className="pointer-coarse:min-h-10">
              {TYPE_LABELS[type]}
              <span className="np-type-count">{count}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
