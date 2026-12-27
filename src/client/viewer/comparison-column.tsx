import { createContext, use } from 'react';

export const ComparisonColumn = createContext(false);

export function ResultCount({ shown, total, unit }: { shown: number; total: number; unit: string }) {
  if (!use(ComparisonColumn)) return null;
  return (
    <p className="compare-result-count" aria-live="polite">
      {shown} of {total} {unit}
    </p>
  );
}
