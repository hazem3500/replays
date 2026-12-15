import { buildIndexEntries, DEFAULT_SORT, type IndexEntry, type Sort, sortEntries } from './library-entries.ts';
import type { ReplaySourceLink, ReplaySummary } from './replay.ts';

export const LIBRARY_PAGE_SIZE = 50;
export const LIBRARY_KEY = ['index', 'library'] as const;

export interface LibraryHistoryItem {
  kind: IndexEntry['kind'];
  id: string;
  title: string;
  at: string;
  status: string;
}

export type LibraryEntry = IndexEntry & {
  history?: { recordings: number; older: LibraryHistoryItem[] };
};

export interface LibraryPage {
  entries: LibraryEntry[];
  hosts: string[];
  tags: string[];
  counts: Record<string, number> & { all: number };
  totals: { replays: number; suites: number; rows: number };
  next?: string;
  older?: string;
  emptyLibrary: boolean;
  archived: boolean;
}

export const hasDate = (at: string, from?: string, until?: string) => (!from || at >= from) && (!until || at < until);

export function isEmptyCapture(summary: ReplaySummary) {
  return !summary.thumbhash && !summary.host && (!summary.url || summary.url === 'about:blank');
}

function sourceKey(source: ReplaySourceLink) {
  try {
    const url = new URL(source.url);
    if (url.protocol !== 'https:' || !url.pathname.replace(/\//g, '')) return;
    if (url.username || url.password) return;
    if (url.hostname !== 'github.com') return url.href;
    const match = url.pathname.match(/^\/[^/]+\/[^/]+\/(?:pull|issues)\/\d+(?=\/|$)/i);
    if (!match) return;
    return `${url.origin}${match[0].toLowerCase()}`;
  } catch {
    // why: older source links may contain invalid addresses.
  }
}

function suiteRunCount(entry: Extract<IndexEntry, { kind: 'suite' }>) {
  return entry.runs.filter((run) => Boolean(run.replayId && run.replay)).length;
}

export function libraryReplayCount(entry: LibraryEntry): number {
  return entry.history?.recordings ?? (entry.kind === 'session' ? 1 : suiteRunCount(entry));
}

function historyItem(entry: IndexEntry): LibraryHistoryItem {
  const {
    kind,
    id,
    values: { title, capturedAt: at, errors },
  } = entry;
  const replayStatus = errors ? 'Errors recorded' : 'No errors recorded';
  const status = entry.kind === 'suite' ? entry.status : replayStatus;
  return { kind, id, title, at, status };
}

export function groupLibraryEntries(entries: IndexEntry[]): LibraryEntry[] {
  const grouped = new Map<string, IndexEntry[]>();
  const singles: LibraryEntry[] = [];
  for (const entry of entries) {
    const key =
      entry.kind === 'session'
        ? entry.summary.sources?.map(sourceKey).find(Boolean)
        : entry.suite.subject && sourceKey(entry.suite.subject);
    if (!key) {
      singles.push(entry);
      continue;
    }
    const group = grouped.get(key);
    if (group) group.push(entry);
    else grouped.set(key, [entry]);
  }
  for (const group of grouped.values()) {
    const [latest, ...older] = group.toSorted((a, b) => b.values.capturedAt.localeCompare(a.values.capturedAt) || a.id.localeCompare(b.id));
    if (!latest) continue;
    singles.push(
      older.length
        ? {
            ...latest,
            history: { recordings: group.reduce((sum, entry) => sum + libraryReplayCount(entry), 0), older: older.map(historyItem) },
          }
        : latest,
    );
  }
  return singles;
}

export interface LibraryPosition {
  kind: IndexEntry['kind'];
  id: string;
  at: string;
  value: string | number;
}

export function libraryPosition(entry: LibraryEntry, sort: Sort): LibraryPosition {
  return { kind: entry.kind, id: entry.id, at: entry.values.capturedAt, value: entry.values[sort.key] };
}

export function compareLibraryPositions(a: LibraryPosition, b: LibraryPosition, sort: Sort) {
  const order =
    typeof a.value === 'number' && typeof b.value === 'number' ? a.value - b.value : String(a.value).localeCompare(String(b.value));
  return (
    order * (sort.direction === 'ascending' ? 1 : -1) ||
    b.at.localeCompare(a.at) ||
    a.kind.localeCompare(b.kind) ||
    a.id.localeCompare(b.id)
  );
}

/**
 * The whole library as one `GET /api/replays?library=1` page, newest first and without a date range, for a static host
 * that cannot run the server's paging or filters (the site demo's samples are older than any recent range).
 */
export function staticLibraryPage(summaries: ReplaySummary[]): LibraryPage {
  const entries = groupLibraryEntries(sortEntries(buildIndexEntries(summaries, [], {}), DEFAULT_SORT));
  return {
    entries,
    hosts: [...new Set(summaries.map((summary) => summary.host).filter(Boolean))].sort(),
    tags: [...new Set(summaries.flatMap((summary) => summary.tags ?? []))].sort(),
    counts: { all: entries.length },
    totals: { replays: entries.reduce((sum, entry) => sum + libraryReplayCount(entry), 0), suites: 0, rows: entries.length },
    emptyLibrary: entries.length === 0,
    archived: false,
  };
}
