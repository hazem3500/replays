import { useState } from 'react';

import { Button } from '@/components/ui/button.tsx';

import { customRange, type LibraryRange } from '../library-range.ts';
import { SwitchRow } from './FilterRows.tsx';
import type { FilterState } from './model.ts';

export function LibraryFilters({ range, setRange, showEmpty, setShowEmpty }: FilterState) {
  const [custom, openCustom] = useState(false);
  const [from, setFrom] = useState(range?.kind === 'custom' ? range.from : '');
  const [to, setTo] = useState(range?.kind === 'custom' ? range.to : '');
  if (!range || !setRange || !setShowEmpty) return null;
  const dates = customRange(from, to);
  const selectRange = (kind: string) => {
    openCustom(kind === 'custom');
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
      {custom || range.kind === 'custom' ? (
        <CustomDates from={from} to={to} setFrom={setFrom} setTo={setTo} dates={dates} apply={setRange} />
      ) : null}
      <SwitchRow
        filter={{ key: 'empty', label: 'Show empty captures', checked: showEmpty ?? false, icon: 'plugin', onChange: setShowEmpty }}
      />
      <div className="filter-separator" role="presentation" />
    </div>
  );
}

function CustomDates({
  from,
  to,
  setFrom,
  setTo,
  dates,
  apply,
}: {
  from: string;
  to: string;
  setFrom: (value: string) => void;
  setTo: (value: string) => void;
  dates: LibraryRange | undefined;
  apply: (range: LibraryRange) => void;
}) {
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
