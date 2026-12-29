import { createContext, use } from 'react';

export const ComparisonColumn = createContext(false);

/** What a screen reader hears when the shared filters change: one total across the replays, not one count per column. */
export function ResultAnnouncement({ shown, total, replays, unit }: { shown: number; total: number; replays: number; unit: string }) {
  return (
    <span className="visually-hidden" role="status">
      {shown} of {total} {unit} in {replays} {replays === 1 ? 'replay' : 'replays'}
    </span>
  );
}

export function ResultCount({ shown, total, unit }: { shown: number; total: number; unit: string }) {
  if (!use(ComparisonColumn)) return null;
  return (
    <p className="compare-result-count">
      {shown} of {total} {unit}
    </p>
  );
}
