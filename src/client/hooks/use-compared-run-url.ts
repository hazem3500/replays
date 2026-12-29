import type { CompareLayout } from '../compare/compare-search.ts';
import { comparedRunUrl } from '../suite/compared-run-link.ts';

/**
 * The address for another run picked while comparing. Its inputs arrive as hook arguments, which keeps the React
 * Compiler from tying the page's run lists to the click handler that calls it.
 */
export function useComparedRunUrl(layout: CompareLayout, onStage: string, leaveRun: (() => string | null) | undefined) {
  return (href: string, to: string) => comparedRunUrl({ href, base: location.href, layout, onStage, to, leaveRun });
}
