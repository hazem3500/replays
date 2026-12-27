import { createContext, use } from 'react';

export const ComparisonColumn = createContext(false);

/** The one column whose result count is read out, so a screen reader hears one update per search, not one per replay. */
export const AnnouncedColumn = createContext(false);

export function ResultCount({ shown, total, unit }: { shown: number; total: number; unit: string }) {
  if (!use(ComparisonColumn)) return null;
  return (
    <p className="compare-result-count" aria-live={use(AnnouncedColumn) ? 'polite' : undefined}>
      {shown} of {total} {unit}
    </p>
  );
}
