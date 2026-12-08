import { formatClock, type ReplaySummary } from '../../shared/replay.ts';
import { indexReplaysQuery } from '../index/index-queries.ts';
import { type PaletteItem, type PaletteSection, refreshPalette } from '../palette/store.ts';
import { queryClient } from '../queries.ts';
import { type Comparable, lastPassing, rankCandidates } from './candidates.ts';

/** Likely counterparts the palette lists before "Choose a recording…". */
const SHOWN = 4;

export interface CompareSectionInput {
  base: Comparable;
  /** The recordings list as the home page last loaded it; undefined until it has. */
  replays: readonly ReplaySummary[] | undefined;
  /** Already on the stage. */
  exclude: readonly string[];
  pick: (id: string) => void;
  /** Opens the full "Compare with…" picker. */
  choose: () => void;
}

/** The recordings list the home page cached; when there is none yet, it loads it and refreshes the open palette. */
export function cachedReplays(): readonly ReplaySummary[] | undefined {
  const query = indexReplaysQuery('');
  const cached = queryClient.getQueryData(query.queryKey);
  if (!cached)
    void queryClient
      .query(query)
      .catch(() => {})
      .then(() => refreshPalette());
  return cached;
}

function row(replay: ReplaySummary, detail: string, pick: (id: string) => void): PaletteItem {
  return {
    id: `compare-${replay.id}`,
    label: replay.title || replay.id,
    detail,
    time: formatClock(replay.duration),
    keywords: `compare ${replay.url}`,
    run: () => pick(replay.id),
  };
}

/**
 * "Compare with…": the last passing run of the same test first, then the likeliest counterparts, then a row that opens
 * the full picker. Built from the cached recordings list, so opening the palette never waits on the network.
 */
export function compareSection({ base, replays, exclude, pick, choose }: CompareSectionInput): PaletteSection {
  const open = (replays ?? []).filter((replay) => !exclude.includes(replay.id));
  const passing = lastPassing(base, open);
  const similar = rankCandidates(base, open).similar.filter((replay) => replay.id !== passing?.id);
  const items = [
    ...(passing ? [row(passing, 'Last passing run', pick)] : []),
    ...similar.slice(0, passing ? SHOWN - 1 : SHOWN).map((replay) => row(replay, 'Likely match', pick)),
  ];
  items.push({ id: 'compare-choose', label: 'Choose a recording to compare', keywords: 'compare with add recording', run: choose });
  return { title: 'Compare with…', items };
}
