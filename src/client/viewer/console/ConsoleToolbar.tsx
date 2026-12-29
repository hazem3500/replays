import { usePanelSearchMotion } from '../../hooks/use-panel-search-motion.ts';
import { AnimatedIcon } from '@/components/animated-icon.tsx';
import { type KeyboardEvent as ReactKeyboardEvent, useRef } from 'react';

import { usePanelSearch } from '../carried-filters.ts';
import { ResultAnnouncement } from '../comparison-column.tsx';
import { InspectorSearch } from '../ComparisonControls.tsx';

import type { LevelFilter } from './model.ts';

const LEVEL_CHIPS: ReadonlyArray<{ id: LevelFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'focus', label: 'Focus' },
  { id: 'error', label: 'Errors' },
  { id: 'warn', label: 'Warnings' },
  { id: 'info', label: 'Info' },
  { id: 'debug', label: 'Debug' },
];

const STRINGS = {
  levels: 'Show messages',
  search: 'Search messages',
  closeSearch: 'Close search',
  placeholder: 'Text in the message or page',
  everyReplay: 'Every replay: message or page text',
  shown: (shown: number) => `${shown} ${shown === 1 ? 'message' : 'messages'}`,
  infoHint: 'Info and log',
  focusHint: 'What this run marked to look at',
};

const keepKeys = (event: ReactKeyboardEvent<HTMLElement>) => {
  if ([' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) event.stopPropagation();
};

/**
 * One row, as Network's: the level chips are the filters and the summary (All 14 · Errors 3 · Warnings 2), and
 * search opens in place of the chips instead of adding a row.
 */
export function ConsoleToolbar({
  counts,
  level,
  text,
  shown,
  onLevel,
  onText,
  focusChip = false,
  comparison = false,
  announce,
}: {
  counts: Readonly<Record<LevelFilter, number>>;
  level: LevelFilter;
  text: string;
  /** Messages left after filtering. */
  shown: number;
  onLevel: (level: LevelFilter) => void;
  onText: (text: string) => void;
  /** Keeps Focus on show at 0: another compared run has markers this one does not match. */
  focusChip?: boolean;
  comparison?: boolean;
  /** Comparison: the totals the shared toolbar reads out, since the columns do not. */
  announce?: { total: number; replays: number } | undefined;
}) {
  const search = usePanelSearch('console', text);
  const searching = search.state !== 'closed';
  const trigger = useRef<HTMLButtonElement>(null);
  const closeSearch = () => {
    onText('');
    search.close();
    requestAnimationFrame(() => trigger.current?.focus());
  };
  return (
    <div className="np-toolbar" data-searching={searching || undefined}>
      <div className="np-chips" role="group" aria-label={STRINGS.levels}>
        {LEVEL_CHIPS.filter(
          (chip) => chip.id === 'all' || counts[chip.id] > 0 || chip.id === level || (chip.id === 'focus' && focusChip),
        ).map((chip) => (
          <button
            key={chip.id}
            type="button"
            className="np-chip"
            data-level={chip.id}
            data-testid={`console-level-${chip.id}`}
            aria-pressed={level === chip.id}
            title={chip.id === 'info' ? STRINGS.infoHint : chip.id === 'focus' ? STRINGS.focusHint : undefined}
            onClick={() => onLevel(level === chip.id ? 'all' : chip.id)}
            onKeyDown={keepKeys}
          >
            {chip.id === 'all' ? null : <span className="cp-dot" data-level={chip.id} aria-hidden="true" />}
            {chip.label}
            <span className="np-chip-count">{counts[chip.id]}</span>
          </button>
        ))}
      </div>
      <span className="np-spacer" />
      {comparison || shown === counts.all ? null : (
        <span className="np-shown" aria-live="polite">
          {STRINGS.shown(shown)}
        </span>
      )}
      {comparison && announce ? (
        <ResultAnnouncement shown={shown} total={announce.total} replays={announce.replays} unit="messages" />
      ) : null}
      {comparison ? (
        <InspectorSearch text={text} onText={onText} label={STRINGS.search} placeholder={STRINGS.everyReplay} />
      ) : searching ? (
        <SearchField text={text} onText={onText} onClose={closeSearch} restored={search.state === 'restored'} />
      ) : (
        <button
          ref={trigger}
          type="button"
          className="np-icon"
          aria-label={STRINGS.search}
          data-active={text ? '' : undefined}
          data-testid="console-search-toggle"
          onClick={search.open}
          onKeyDown={keepKeys}
        >
          <AnimatedIcon name="search" />
        </button>
      )}
    </div>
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
