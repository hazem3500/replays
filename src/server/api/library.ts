import * as z from 'zod/mini';

import type { PluginRegistry } from '../../plugin/registry.ts';
import {
  buildIndexEntries,
  entryProfiles,
  type IndexEntry,
  kindFromSearch,
  type Sort,
  sortFromSearch,
} from '../../shared/library-entries.ts';
import {
  compareLibraryPositions,
  groupLibraryEntries,
  hasDate,
  isEmptyCapture,
  LIBRARY_PAGE_SIZE,
  type LibraryEntry,
  type LibraryPage,
  libraryPosition,
  type LibraryPosition,
  libraryReplayCount,
} from '../../shared/library-page.ts';
import { personMatch } from '../../shared/people.ts';
import { matchesFilters, type ReplayFilters } from '../../shared/replay.ts';
import { suitePersonMatch } from '../../shared/review-suite.ts';
import type { Identity } from '../auth/types.ts';
import { decorateSummary, decorateSuite, forMeQuery, identityForLibraryCounts } from '../people.ts';
import { applyIndexFilters } from '../summary-fields.ts';
import type { ApiServices } from './services.ts';

const cursorSchema = z.object({
  older: z.boolean(),
  position: z.exactOptional(
    z.object({
      kind: z.enum(['session', 'suite']),
      id: z.string(),
      at: z.string(),
      value: z.union([z.string(), z.number()]),
    }),
  ),
});
type Cursor = z.output<typeof cursorSchema>;

function decodeCursor(value: string | null): Cursor | undefined {
  if (!value || value.length > 1024) return undefined;
  try {
    const result = cursorSchema.safeParse(JSON.parse(Buffer.from(value, 'base64url').toString('utf8')));
    return result.success ? result.data : undefined;
  } catch {
    return undefined;
  }
}

const encodeCursor = (cursor: Cursor) => Buffer.from(JSON.stringify(cursor)).toString('base64url');
const timestamp = (value: string | null) =>
  value && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) && Number.isFinite(Date.parse(value)) ? value : undefined;

function decorateEntry(registry: PluginRegistry, entry: LibraryEntry): LibraryEntry {
  if (entry.kind === 'session') return { ...entry, summary: decorateSummary(registry, entry.summary) };
  const suite = decorateSuite(registry, entry.suite);
  const runs = new Map(suite.runDetails.map((run) => [run.id, run]));
  return { ...entry, suite, runs: entry.runs.map((run) => runs.get(run.id) ?? run) };
}

function pageOf(groups: LibraryEntry[], cursor: Cursor | undefined, from: string | undefined, sort: Sort) {
  const archived = cursor?.older ?? false;
  const isRecent = (entry: LibraryEntry) => hasDate(entry.values.capturedAt, from);
  const candidates = groups.filter((entry) => isRecent(entry) !== archived);
  const position = (entry: LibraryEntry) => libraryPosition(entry, sort);
  const compare = (a: LibraryPosition, b: LibraryPosition) => compareLibraryPositions(a, b, sort);
  const remaining = candidates.filter((entry) => !cursor?.position || compare(position(entry), cursor.position) > 0);
  const slice = remaining.toSorted((a, b) => compare(position(a), position(b))).slice(0, LIBRARY_PAGE_SIZE);
  const last = slice.at(-1);
  const next = last && remaining.length > slice.length ? encodeCursor({ older: archived, position: position(last) }) : undefined;
  const older = !archived && !next && from && groups.some((entry) => !isRecent(entry)) ? encodeCursor({ older: true }) : undefined;
  return { candidates, slice, next, older, archived };
}

export async function listLibraryPage(
  { deployment: { store }, registry }: ApiServices,
  query: URLSearchParams,
  identity: Identity,
  filters: ReplayFilters,
): Promise<LibraryPage> {
  const from = timestamp(query.get('after'));
  const until = timestamp(query.get('before'));
  const showEmpty = query.get('empty') === '1';
  const cursor = decodeCursor(query.get('cursor'));
  const sort = sortFromSearch(query.toString());
  const kind = kindFromSearch(query.toString());
  const { profile, purpose, ...unscopedFilters } = filters;
  const selectedProfile = profile ?? purpose;
  const [allSessions, suites] = await Promise.all([store.list(), store.listSuiteIndex()]);
  const knownFilters = Object.fromEntries(
    registry.indexFilters.flatMap(({ value }) => {
      const setting = query.get(value.param);
      return setting ? [[value.param, setting]] : [];
    }),
  );
  const sessions = applyIndexFilters(
    registry.indexFilters,
    query,
    allSessions.filter((summary) => matchesFilters(summary, unscopedFilters)),
  );
  const entries = buildIndexEntries(sessions, suites, { ...unscopedFilters, params: knownFilters }, kind).filter(
    (entry) =>
      hasDate(entry.values.capturedAt, undefined, until) && (entry.kind === 'suite' || showEmpty || !isEmptyCapture(entry.summary)),
  );
  const forMe = query.get('for') === 'me';
  const me = forMe ? forMeQuery(registry, query, identity) : identityForLibraryCounts(registry, query, identity);
  const roles = registry.people?.value.roles;
  const mine = (entry: IndexEntry) =>
    Boolean(me && (entry.kind === 'session' ? personMatch(entry.summary.people, me, roles) : suitePersonMatch(entry.suite, me, roles)));
  const recent = entries.filter((entry) => hasDate(entry.values.capturedAt, from));
  const counts: LibraryPage['counts'] = {
    all: groupLibraryEntries(recent).length,
    'for-you': groupLibraryEntries(recent.filter(mine)).length,
  };
  const profiles = new Set(recent.flatMap(entryProfiles));
  for (const id of profiles) {
    counts[id] = groupLibraryEntries(recent.filter((entry) => entryProfiles(entry).includes(id))).length;
  }
  const visible = entries.filter(
    (entry) => (!selectedProfile || entryProfiles(entry).includes(selectedProfile)) && (!forMe || mine(entry)),
  );
  const { candidates, slice, next, older, archived } = pageOf(groupLibraryEntries(visible), cursor, from, sort);
  const options = allSessions.filter((summary) => hasDate(summary.capturedAt, from, until));
  return {
    entries: slice.map((entry) => decorateEntry(registry, entry)),
    counts,
    hosts: [...new Set(options.map((summary) => summary.host).filter(Boolean))].sort(),
    tags: [...new Set(options.flatMap((summary) => summary.tags ?? []))].sort(),
    totals: {
      replays: candidates.reduce((sum, entry) => sum + libraryReplayCount(entry), 0),
      suites: candidates.filter((entry) => entry.kind === 'suite').length,
      rows: candidates.length,
    },
    emptyLibrary: !allSessions.length && !suites.length,
    archived,
    ...(next ? { next } : {}),
    ...(older ? { older } : {}),
  };
}
