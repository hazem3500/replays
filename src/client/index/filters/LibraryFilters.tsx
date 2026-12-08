import { useState } from 'react';

import { Button } from '@/components/ui/button.tsx';

import { customRange, type LibraryRange } from '../library-range.ts';
import { SwitchRow } from './FilterRows.tsx';
import type { FilterState } from './model.ts';

export function LibraryFilters({ range, setRange, showEmpty, setShowEmpty }: FilterState) {
  const [editingRange, setEditingRange] = useState<LibraryRange>();
  const editRange = (next?: LibraryRange) => setEditingRange(next);
  if (!range || !setRange || !setShowEmpty) return null;
  // why: an unapplied draft belongs to this selection, so resetting the range closes it even if the preset stays the same.
  const custom = range.kind === 'custom' || editingRange === range;
  const selectRange = (kind: string) => {
    editRange(kind === 'custom' ? range : undefined);
    if (kind === 'today' || kind === 'week' || kind === 'month' || kind === 'all') setRange({ kind });
  };
  return (
    <div className="filter-list">
      <label className="filter-row filter-text-row">
        <span className="filter-row-label">Date</span>
        <select
          className="filter-text-input min-h-11 max-w-full"
          aria-label="Date"
          data-filter-key="date"
          value={custom ? 'custom' : range.kind}
          onChange={(event) => selectRange(event.currentTarget.value)}
        >
          <option value="all">Any time</option>
          <option value="today">Today</option>
          <option value="week">Last 7 days</option>
          <option value="month">Last 30 days</option>
          <option value="custom">Custom dates</option>
        </select>
      </label>
      {custom ? (
        <CustomDates
          range={range}
          apply={(next) => {
            editRange();
            setRange(next);
          }}
        />
      ) : null}
      <SwitchRow
        filter={{ key: 'empty', label: 'Show empty captures', checked: showEmpty ?? false, icon: 'plugin', onChange: setShowEmpty }}
      />
      <div className="filter-separator" role="presentation" />
    </div>
  );
}

function CustomDates({ range, apply }: { range: LibraryRange; apply: (range: LibraryRange) => void }) {
  const [from, setFrom] = useState(range.kind === 'custom' ? range.from : '');
  const [to, setTo] = useState(range.kind === 'custom' ? range.to : '');
  const dates = customRange(from, to);
  return (
    <form
      className="grid gap-1 px-2 pb-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (dates) apply(dates);
      }}
    >
      <label className="filter-row filter-text-row">
        <span className="filter-row-label">From</span>
        <input
          type="date"
          className="filter-text-input min-h-11 max-w-full"
          value={from}
          max={to || undefined}
          onChange={(event) => setFrom(event.currentTarget.value)}
          required
        />
      </label>
      <label className="filter-row filter-text-row">
        <span className="filter-row-label">Through</span>
        <input
          type="date"
          className="filter-text-input min-h-11 max-w-full"
          value={to}
          min={from || undefined}
          onChange={(event) => setTo(event.currentTarget.value)}
          required
        />
      </label>
      <Button type="submit" variant="secondary" className="min-h-11" disabled={!dates}>
        Apply dates
      </Button>
    </form>
  );
}
