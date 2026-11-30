import { matchesFilters, type ReplayFilters, type ReplaySummary } from './replay.ts';
import { type ReviewSuiteIndexEntry, type ReviewSuiteIndexRun, type SuiteOverallStatus, suiteOverallStatus } from './review-suite.ts';

export type SortKey = 'title' | 'host' | 'capturedAt' | 'duration' | 'steps' | 'errors';
export interface Sort {
  key: SortKey;
  direction: 'ascending' | 'descending';
}

export const DEFAULT_SORT: Sort = { key: 'capturedAt', direction: 'descending' };
const SORT_KEYS: readonly SortKey[] = ['title', 'host', 'capturedAt', 'duration', 'steps', 'errors'];

/** `sort=errors` (ascending) or `sort=-errors` (descending); absent for the default. */
export function sortFromSearch(search: string): Sort {
  const raw = new URLSearchParams(search).get('sort') ?? '';
  const field = raw.replace(/^-/, '');
  const key = SORT_KEYS.find((candidate) => candidate === field);
  if (!key) return DEFAULT_SORT;
  return { key, direction: raw.startsWith('-') ? 'descending' : 'ascending' };
}

export type IndexKind = 'suites' | 'sessions';

export function kindFromSearch(search: string): IndexKind | undefined {
  const kind = new URLSearchParams(search).get('kind');
  return kind === 'suites' || kind === 'sessions' ? kind : undefined;
}

/** The profiles an entry counts under: a replay's own; a suite's, those of its runs' replays. */
export function entryProfiles(entry: IndexEntry): string[] {
  if (entry.kind === 'session') return entry.summary.profile ? [entry.summary.profile] : [];
  return [...new Set(entry.suite.runDetails.flatMap((run) => (run.replay?.profile ? [run.replay.profile] : [])))];
}

/** Entries per profile segment. The segments narrow the list after the other filters, so every tab shows its count. */
export function profileCounts(entries: readonly IndexEntry[]) {
  const counts: Record<string, number> & { all: number } = { all: entries.length };
  for (const entry of entries) for (const profile of entryProfiles(entry)) counts[profile] = (counts[profile] ?? 0) + 1;
  return counts;
}

export function errorCount(summary: ReplaySummary) {
  return summary.consoleErrors + summary.failedRequests;
}

interface SortValues {
  title: string;
  host: string;
  capturedAt: string;
  duration: number;
  steps: number;
  errors: number;
}

export type IndexEntry =
  | { kind: 'session'; id: string; summary: ReplaySummary; values: SortValues }
  | {
      kind: 'suite';
      id: string;
      suite: ReviewSuiteIndexEntry;
      status: SuiteOverallStatus;
      /** Runs that match the filters, in sequence order (all of them when the suite itself matches). */
      runs: ReviewSuiteIndexRun[];
      hiddenRuns: number;
      /** True when the suite's own title or subject matched, rather than one of its runs. */
      matchedBySuite: boolean;
      hosts: string[];
      consoleErrors: number;
      failedRequests: number;
      values: SortValues;
    };

function runMatches(run: ReviewSuiteIndexRun, filters: ReplayFilters, query: string, matched?: ReadonlySet<string>) {
  const { q: _q, params: _params, ...rest } = filters;
  // why: only the server can apply plugin filters.
  if (matched && !(run.replayId && matched.has(run.replayId))) return false;
  if (run.replay && !matchesFilters(run.replay, rest)) return false;
  if (!run.replay && [rest.host, rest.tag, rest.errors, rest.source === 'human'].some(Boolean)) return false;
  return !query || run.label.toLowerCase().includes(query) || Boolean(run.replay && matchesFilters(run.replay, { q: query }));
}

function suiteEntry(
  suite: ReviewSuiteIndexEntry,
  filters: ReplayFilters,
  matched?: ReadonlySet<string>,
): Extract<IndexEntry, { kind: 'suite' }> | undefined {
  const query = filters.q?.trim().toLowerCase() ?? '';
  const all = suite.runDetails.toSorted((a, b) => a.sequence - b.sequence);
  const text = [suite.title, suite.id, suite.subject ? [suite.subject.provider, suite.subject.label].filter(Boolean).join(' · ') : ''];
  const matchedBySuite =
    !filters.host &&
    !filters.tag &&
    !filters.errors &&
    filters.source !== 'human' &&
    !matched &&
    (!query || text.some((value) => value.toLowerCase().includes(query)));
  const runs = matchedBySuite ? all : all.filter((run) => runMatches(run, filters, query, matched));
  if (!matchedBySuite && runs.length === 0) return undefined;
  const replays = all.flatMap((run) => (run.replay ? [run.replay] : []));
  const sum = (pick: (replay: ReplaySummary) => number) => replays.reduce((total, replay) => total + pick(replay), 0);
  const hosts = [...new Set(replays.map((replay) => replay.host).filter(Boolean))].sort();
  const consoleErrors = sum((replay) => replay.consoleErrors);
  const failedRequests = sum((replay) => replay.failedRequests);
  return {
    kind: 'suite',
    id: suite.id,
    suite,
    status: suiteOverallStatus(all),
    runs,
    hiddenRuns: all.length - runs.length,
    matchedBySuite,
    hosts,
    consoleErrors,
    failedRequests,
    values: {
      title: suite.title,
      host: hosts[0] ?? '',
      capturedAt: suite.createdAt,
      duration: sum((replay) => replay.duration),
      steps: sum((replay) => replay.steps),
      errors: consoleErrors + failedRequests,
    },
  };
}

/**
 * One list for both kinds of row. Sessions arrive already filtered by the server;
 * suites are filtered here: a suite stays when it, or any of its runs, matches.
 * Replays recorded for a suite run are listed only under that suite.
 */
export function buildIndexEntries(
  sessions: ReplaySummary[],
  suites: ReviewSuiteIndexEntry[],
  filters: ReplayFilters,
  kind?: IndexKind,
): IndexEntry[] {
  const inSuites = new Set(suites.flatMap((suite) => suite.runDetails.flatMap((run) => (run.replayId ? [run.replayId] : []))));
  const entries: IndexEntry[] = [];
  const matched = Object.keys(filters.params ?? {}).length ? new Set(sessions.map((summary) => summary.id)) : undefined;
  if (kind !== 'sessions') {
    for (const suite of suites) {
      const entry = suiteEntry(suite, filters, matched);
      if (entry) entries.push(entry);
    }
  }
  if (kind !== 'suites') {
    for (const summary of sessions) {
      if (inSuites.has(summary.id)) continue;
      const { id, title, host, capturedAt, duration, steps } = summary;
      entries.push({ kind: 'session', id, summary, values: { title, host, capturedAt, duration, steps, errors: errorCount(summary) } });
    }
  }
  return entries;
}

export function sortEntries(entries: IndexEntry[], sort: Sort) {
  const factor = sort.direction === 'ascending' ? 1 : -1;
  return entries.toSorted((a, b) => {
    const left = a.values[sort.key];
    const right = b.values[sort.key];
    const order = typeof left === 'number' && typeof right === 'number' ? left - right : String(left).localeCompare(String(right));
    return order * factor || b.values.capturedAt.localeCompare(a.values.capturedAt);
  });
}
