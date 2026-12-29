import type { CompareLayout } from '../compare/compare-search.ts';

export interface ComparedRunMove {
  /** The address of the run being moved to, with the current query appended. */
  href: string;
  base: string;
  /** The layout the comparison shows now. */
  layout: CompareLayout;
  /** Ids of every recording the comparison lays out, hidden ones included, joined by commas. */
  onStage: string;
  to: string;
  leaveRun: (() => string | null) | undefined;
}

/**
 * The address for another run picked while comparing. A time range is one recording's clock, so it stays only while the
 * recordings on stage stay the same: Single shows one run at a time, and a run outside the stage is another comparison.
 * Search text and the other filters, and every other key, always carry over.
 */
export function comparedRunUrl({ href, base, layout, onStage, to, leaveRun }: ComparedRunMove) {
  const next = new URL(href, base);
  const stays = layout !== 'single' && onStage.split(',').includes(to);
  if (stays || !leaveRun) return next;
  const filters = leaveRun();
  if (filters) next.searchParams.set('filters', filters);
  else next.searchParams.delete('filters');
  return next;
}
