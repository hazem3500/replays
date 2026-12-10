import type { BlockAction, SeriesFilter } from '../../../../shared/overview-v2.ts';
import { formatClock, type ReplayStep } from '../../../../shared/replay.ts';
import { usePlayer } from '../../../player.ts';
import { type CarriedFilterValues, useApplyFilters } from '../../carried-filters.ts';
import { useViewer } from '../../context.ts';
import { NO_FILTER } from '../../network/model.ts';
import { stepRef } from './playback.ts';

const STRINGS = {
  compare: (at: number) => `Pick a run to compare from the header; the playhead is at ${formatClock(at)}.`,
  label: (action: BlockAction, steps: readonly ReplayStep[]) => {
    if (action.do === 'seek') {
      const index = action.step === undefined ? -1 : stepRef(steps, action.step);
      return index === -1 ? `Go to ${formatClock(action.at ?? 0)}` : `Go to ${steps[index]?.label ?? 'step'}`;
    }
    if (action.do === 'open') return `Open ${action.tab[0]?.toUpperCase()}${action.tab.slice(1)}${action.filter ? ', filtered' : ''}`;
    if (action.do === 'compare') return 'Compare here';
    return 'Add a note here';
  },
};

const wildcardText = (pattern: string) => pattern.replaceAll('*', '').trim();

/** An open action's filter in the inspector's own terms: failures by status, everything else as search text. */
export function carriedFilters(tab: string, filter: SeriesFilter | undefined): Partial<CarriedFilterValues> {
  if (!filter) return {};
  if (tab === 'network') {
    const failing = filter.status !== undefined && (typeof filter.status === 'number' ? filter.status >= 400 : filter.status >= '4xx');
    return { network: { ...NO_FILTER, ...(failing ? { status: 'failed' as const } : {}), text: wildcardText(filter.url ?? '') } };
  }
  if (tab === 'console') return { consoleLevel: 'all', consoleText: wildcardText(filter.text ?? '') };
  return {};
}

/**
 * Runs an author-wired action. Only these four exist; each maps to something the viewer already does, so a spec can
 * move the playhead or the inspector but never run anything.
 */
export function useBlockAction({ focused, onNote }: { focused: boolean; onNote: (at: number) => void }) {
  const player = usePlayer();
  const { steps, goToStep, setTab, notify } = useViewer();
  const applyFilters = useApplyFilters();
  const run = (action: BlockAction) => {
    if (action.do === 'seek') {
      const index = action.step === undefined ? -1 : stepRef(steps, action.step);
      // why: only the focused recording's steps are the viewer's steps, so other columns seek by time.
      if (index !== -1 && focused) goToStep(index);
      else player.seek(index === -1 ? (action.at ?? 0) : (steps[index]?.at ?? 0));
    } else if (action.do === 'open') {
      applyFilters(carriedFilters(action.tab, action.filter));
      setTab(action.tab);
    } else if (action.do === 'compare') {
      if (action.at !== undefined) player.seek(action.at);
      notify(STRINGS.compare(action.at ?? player.getTime()));
    } else onNote(player.getTime());
  };
  return { run, label: (action: BlockAction) => STRINGS.label(action, steps) };
}
