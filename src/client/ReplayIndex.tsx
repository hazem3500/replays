import { useIndexPluginEvents } from './hooks/use-index-plugin-events.ts';
import { SignInError, fetchPage, signInHref, useSignInRedirect } from './sign-in.tsx';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatedText } from '@/components/animated-text.tsx';

import { PRODUCT_SLUG } from '../shared/brand.ts';
import { isHandleValue, MAX_LINKED_HANDLES, personMatch, type PersonIdentity } from '../shared/people.ts';
import {
  DEFAULT_SORT,
  errorCount,
  type IndexEntry,
  type IndexKind,
  kindFromSearch,
  profileCounts,
  type Sort,
  sortFromSearch,
  type SortKey,
} from '../shared/library-entries.ts';
import type { ReplayFilters, ReplaySummary } from '../shared/replay.ts';
import { suitePersonMatch } from '../shared/review-suite.ts';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select.tsx';
import { cn } from '@/lib/utils.ts';

import { productName } from './config.ts';
import { filtersFromSearch, searchFromFilters, VIEW_KEY, storedView } from './index/route-state.ts';
import { useAutoRetry } from './hooks/use-auto-retry.ts';
import { useStickyStack } from './hooks/use-sticky-stack.ts';
import { usePluginSnapshot } from './plugins/PluginUi.tsx';
import { Feed, type FeedView, FeedSkeleton } from './index/Feed.tsx';
import { FailedChip } from './index/FailedChip.tsx';
import { ViewSwitch } from './index/ViewSwitch.tsx';
import { feedTransition, staggerIn } from './index/feed-transition.ts';
import { useHydrated } from './hooks/use-hydrated.ts';
import { useIndexPersistence } from './hooks/use-index-persistence.ts';
import { libraryQuery } from './index/library-query.ts';
import {
  DEFAULT_LIBRARY_RANGE,
  isDefaultRange,
  type LibraryRange,
  libraryRange,
  libraryRequest,
  librarySearch,
  rangeLabel,
} from './index/library-range.ts';
import { LibraryMore } from './index/LibraryMore.tsx';
import { rememberListed } from './transitions/open-hint.ts';
import { CommandSearch, IndexIdentity, type ProfileCounts, ProfileSegments, ScopeBar } from './index/IndexHeader.tsx';
import { indexProfiles, pageProfiles } from './profiles.ts';
import { useMediaQuery } from './media.ts';
import { SortMenu } from './ReplayIndexCompact.tsx';
import { activeFilterTokens, FilterMenu, FilterSheet, handleAccepted, type LinkableHandle } from './index/FilterMenu.tsx';
import { IndexEmpty, type IndexEmptyInput } from './index/index-empty.tsx';
import { MeContext } from './index/People.tsx';
import { ExpiredReplays } from './index/ExpiredReplays.tsx';
import { FirstRun } from './index/first-run/FirstRun.tsx';
import { RefreshLine, ScopeCount, type ScopeCountState } from './index/ScopeCount.tsx';
import { IndexSections } from './index/PluginSlots.tsx';
import { apiUrl, appBase } from './api/fetch.ts';
import { writePageCookie } from './page-meta.ts';
import { FOR_YOU, landingTab, parseTabChoice, tabChoiceKey, type TabChoice } from './index/for-you.ts';
import { readStorage, writeStorage } from './storage.ts';
import { playableReplayId } from './suite/runs.ts';
import { Topbar } from './Topbar.tsx';
import { IndexPhoneMenu } from './index/IndexPhoneMenu.tsx';
import { useSignedIn } from './account/AccountMenu.tsx';
import { UploadReplay, type UploadReplayHandle } from './upload/UploadReplay.tsx';
import { useReplayDrop } from './upload/useReplayDrop.tsx';

/** Sortable fields and their names (the sort menu, and `?sort=` validation). */
export const COLUMNS: Array<{ key: SortKey; label: string; numeric?: boolean }> = [
  { key: 'title', label: 'Title' },
  { key: 'host', label: 'Host' },
  { key: 'capturedAt', label: 'Captured' },
  { key: 'duration', label: 'Duration', numeric: true },
  { key: 'steps', label: 'Steps', numeric: true },
  { key: 'errors', label: 'Errors', numeric: true },
];

/** True when a plugin filter is set: those are matched only by the server. */
const hasPluginFilters = (filters: ReplayFilters) => Object.keys(filters.params ?? {}).length > 0;

/** Which kinds of row the index shows; kept in the URL as `kind=`, client-side only. */
/** "For me" (`for=me`): only rows whose people include the signed-in person; kept in the URL like `kind=`. */
export function forMeFromSearch(search: string) {
  return new URLSearchParams(search).get('for') === 'me';
}

const LINKED_KEY = `${PRODUCT_SLUG}-linked-handles`;

/** The handles this browser linked for For me (`{ github: 'octocat' }`), from localStorage. */
export function storedLinkedHandles(): Record<string, string> {
  try {
    const value = JSON.parse(readStorage(LINKED_KEY) ?? '{}') as unknown;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(
      Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && Boolean(entry[1])),
    );
  } catch {
    return {};
  }
}

/** `GET /api/me`: the signed-in identity, plus the deployment's people config when it has one. */
interface Me {
  id: string;
  email?: string;
  /** Accounts the server verified for this person (`api.identity`); they need no linking. */
  handles?: Record<string, string>;
  people?: { roles?: string[]; handles: LinkableHandle[] };
}

/** At or below this width the index is a list, not a table; styles.css keys its compact rules off the same query. */
export const INDEX_COMPACT_QUERY = '(max-width: 640px)';

/** The profile segment, `profile=` (or the older `purpose=`): one of the deployment's profiles, else none (All). */
export function profileFromSearch(search: string, profiles = pageProfiles()): string | undefined {
  const params = new URLSearchParams(search);
  const profile = params.get('profile') ?? params.get('purpose');
  return profiles.some((item) => item.id === profile) ? profile! : undefined;
}

/** Whether the viewer is on a row: a replay's people, or a suite's own and its runs' (the rule `?for=me` applies on the server). */
export function entryIsMine(entry: IndexEntry, me: PersonIdentity): boolean {
  if (!me.email && !Object.keys(me.handles ?? {}).length) return false;
  return (entry.kind === 'session' ? personMatch(entry.summary.people, me) : suitePersonMatch(entry.suite, me)) !== undefined;
}

/** Every tab's count from the one list: All, each profile, and For you (the rows the viewer is on). */
export function tabCounts(entries: readonly IndexEntry[], me: PersonIdentity): ProfileCounts {
  return { ...profileCounts(entries), [FOR_YOU]: entries.filter((entry) => entryIsMine(entry, me)).length };
}

export function indexSearch(
  filters: ReplayFilters,
  kind: IndexKind | undefined,
  sort: Sort = DEFAULT_SORT,
  profileOrForMe?: string | boolean,
  forMe = false,
) {
  const profile = typeof profileOrForMe === 'string' ? profileOrForMe : undefined;
  if (typeof profileOrForMe === 'boolean') forMe = profileOrForMe;
  const params = new URLSearchParams(searchFromFilters(filters));
  if (profile) params.set('profile', profile);
  if (kind) params.set('kind', kind);
  if (forMe) params.set('for', 'me');
  if (sort.key !== DEFAULT_SORT.key || sort.direction !== DEFAULT_SORT.direction)
    params.set('sort', `${sort.direction === 'descending' ? '-' : ''}${sort.key}`);
  const query = params.toString();
  return query ? `?${query}` : '';
}

/** What the index keeps in its history entry so the back button returns to the same view. */
interface IndexHistoryState {
  indexScroll?: number;
}

function indexHistoryState(): IndexHistoryState {
  return (history.state ?? {}) as IndexHistoryState;
}

function patchIndexHistoryState(patch: IndexHistoryState) {
  history.replaceState({ ...history.state, ...patch }, '');
}

export function sortSummaries(items: ReplaySummary[], sort: Sort) {
  const value = (summary: ReplaySummary): string | number => (sort.key === 'errors' ? errorCount(summary) : summary[sort.key]);
  const factor = sort.direction === 'ascending' ? 1 : -1;
  return items.toSorted((a, b) => {
    const left = value(a);
    const right = value(b);
    const order = typeof left === 'number' && typeof right === 'number' ? left - right : String(left).localeCompare(String(right));
    return order * factor || b.capturedAt.localeCompare(a.capturedAt);
  });
}

/** Replays the list shows: top-level sessions plus recorded (unexpired) runs of the listed suites. */
export function replayCount(entries: IndexEntry[]) {
  return entries.reduce(
    (total, entry) => total + (entry.kind === 'session' ? 1 : entry.runs.filter((run) => playableReplayId(run, true)).length),
    0,
  );
}

/**
 * A tab is a client-side filter over the loaded list: the selection and the rows change in one commit, with no page
 * transition (a root cross-fade lit up the header and showed two tabs selected). The tab's own indicator glides.
 */
function switchTab(apply: () => void) {
  feedTransition(apply, 'instant');
  if (window.scrollY > 0) window.scrollTo(0, 0);
}

/**
 * `search` is the address it opens on (Back to other filters, a link: the page remounts on it); `onSearch` gets the
 * filters, sort and view it shows now, for the address and "back to Replays" links.
 */
export function ReplayIndex({
  search: opened,
  onSearch,
  rendered = 'list',
}: {
  search: string;
  onSearch: (search: string) => void;
  /** The view the page was rendered in (the index route's loader says, also for a server render). */
  rendered?: FeedView;
}) {
  const [filters, setFilters] = useState<ReplayFilters>(() => filtersFromSearch(opened));
  const [forMe, setForMe] = useState(() => forMeFromSearch(opened));
  const [storedLinked, setLinked] = useState(storedLinkedHandles);
  const [me, setMe] = useState<Me>();
  const [kind, setKind] = useState<IndexKind | undefined>(() => kindFromSearch(opened));
  const profiles = pageProfiles();
  const [profile, setProfile] = useState<string | undefined>(() => profileFromSearch(opened, profiles));
  const [query, setQuery] = useState(filters.q ?? '');
  const [sort, setSort] = useState<Sort>(() => sortFromSearch(opened));
  const [range, setRange] = useState<LibraryRange>(() => libraryRange(opened));
  const [showEmpty, setShowEmpty] = useState(() => new URLSearchParams(opened).get('empty') === '1');
  const hydrated = useHydrated();
  useIndexPersistence(hydrated);
  const linked = Object.fromEntries(
    (hydrated ? (me?.people?.handles ?? []) : [])
      .flatMap((handle): [string, string][] => {
        const value = storedLinked[handle.id];
        return isHandleValue(value) && handleAccepted(handle, value) ? [[handle.id, value]] : [];
      })
      .slice(0, MAX_LINKED_HANDLES),
  );
  const search = librarySearch(indexSearch(filters, kind, sort, profile, forMe), range, showEmpty);
  useIndexPluginEvents(search);
  const library = useInfiniteQuery(libraryQuery(libraryRequest(search, hydrated, linked)));
  const pages = library.data?.pages;
  const first = pages?.[0];
  const last = pages?.at(-1);
  const seenEntries = new Set<string>();
  const entries = pages
    ?.flatMap((page) => page.entries)
    .filter((entry) => {
      const key = `${entry.kind}:${entry.id}`;
      if (seenEntries.has(key)) return false;
      seenEntries.add(key);
      return true;
    });
  const items = entries?.flatMap((entry) => (entry.kind === 'session' ? [entry.summary] : []));
  const suites = entries?.flatMap((entry) => (entry.kind === 'suite' ? [entry.suite] : []));
  const [accountFailure, setAccountFailure] = useState<SignInError>();
  const authFailure = library.error instanceof SignInError ? library.error : accountFailure;
  const counts = first?.counts;
  const tabs = indexProfiles(profiles, counts, profile);
  const meContext = { ...(me?.email ? { email: me.email } : {}), handles: { ...linked, ...me?.handles } };
  const pending = library.isPending || library.isPlaceholderData || library.isRefetching || query !== (filters.q ?? '');
  const loadMore = () => {
    if (!library.isFetching) void library.fetchNextPage({ cancelRefetch: false });
  };
  // why: the saved view is this browser's; a server render (and its hydration) shows the view it rendered first.
  const [chosenView, setPreferredView] = useState<FeedView>();
  const preferredView: FeedView = chosenView ?? (hydrated ? storedView() : rendered);
  // Phones get a sort menu and a filter sheet instead of the row of selects (same URL state), and always the list.
  const compact = useMediaQuery(INDEX_COMPACT_QUERY);
  const view: FeedView = compact ? 'list' : preferredView;
  const toolbar = useRef<HTMLDivElement>(null);
  const shell = useRef<HTMLElement>(null);
  const upload = useRef<UploadReplayHandle>(null);
  const openUpload = () => upload.current?.open();
  const account = useSignedIn();
  // Drop a replay.json or rrweb export anywhere on the index to upload it.
  const dropOverlay = useReplayDrop((file) => upload.current?.open(file));

  useEffect(() => {
    document.title = productName();
  }, []);

  // Debounce typing into the search box; other filters apply immediately.
  useEffect(() => {
    const timer = window.setTimeout(
      () => setFilters((current) => (current.q === (query || undefined) ? current : withFilter(current, 'q', query || undefined))),
      200,
    );
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    onSearch(search);
  }, [search, onSearch]);

  // Who "me" is, and which handles the deployment lets a person link (used only where people exist).
  useEffect(() => {
    const controller = new AbortController();
    fetchPage(apiUrl('me'), { signal: controller.signal })
      .then(async (response) => (response.ok ? ((await response.json()) as Me) : undefined))
      .then((loaded) => {
        if (loaded && typeof loaded === 'object') setMe(loaded);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted && reason instanceof SignInError) setAccountFailure(reason);
        // Without it the index still works: no "That's you", and For me still matches by email on the server.
      });
    return () => controller.abort();
  }, []);

  // Back from a replay lands where you left: the scroll offset lives in this history entry.
  useEffect(() => {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    let frame = 0;
    const save = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => patchIndexHistoryState({ indexScroll: Math.round(window.scrollY) }));
    };
    window.addEventListener('scroll', save, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', save);
    };
  }, []);

  // The header block sticks; day headings stick right under it, and summary jumps stop there too.
  useStickyStack(shell, toolbar, '--feed-sticky-top');

  const listed = Boolean(entries);
  // Effects re-run when the index is shown again behind a viewer page (routing/KeptIndex.tsx keeps it in an Activity).
  const entered = useRef(false);
  useLayoutEffect(() => {
    if (!listed) return;
    const top = indexHistoryState().indexScroll;
    if (top) window.scrollTo(0, top);
    // A fresh visit: the first items rise in. Back from a replay: the feed is simply there, where you left it.
    if (!entered.current && shell.current) staggerIn(shell.current);
    entered.current = true;
  }, [listed]);
  // What a card opens is known before its bundle loads: the viewer's skeleton takes its shape (transitions/open-hint.ts).
  useEffect(() => {
    if (items) rememberListed(items);
    for (const suite of suites ?? []) rememberListed((suite.runDetails ?? []).flatMap((run) => (run.replay ? [run.replay] : [])));
  }, [items, suites]);
  const filtered = Boolean(
    filters.q ||
    filters.host ||
    filters.tag ||
    filters.errors ||
    filters.source ||
    kind ||
    profile ||
    forMe ||
    hasPluginFilters(filters) ||
    !isDefaultRange(range) ||
    showEmpty,
  );
  // People UI (For me, avatar stacks) only where people exist: the deployment registered them, or the list has some.
  const peopleOn =
    forMe ||
    Boolean(me?.people) ||
    Boolean(items?.some((summary) => summary.people?.length)) ||
    Boolean(suites?.some((suite) => suite.people?.length || suite.runDetails.some((run) => run.replay?.people?.length)));
  const forYouTab = Boolean(me) && (Boolean(me?.email) || Object.keys(me?.handles ?? {}).length > 0 || Object.keys(linked).length > 0);
  let error = '';
  if (library.isError && !library.isFetchNextPageError) {
    error = library.error instanceof TypeError ? `Could not reach ${productName()}. Check your connection.` : library.error.message;
  }
  const unreachable = error.startsWith('Could not reach ') || /\((?:502|503|504)\)$/.test(error);
  const stale = Boolean(entries && error) && !authFailure;
  const signingIn = useSignInRedirect(authFailure);
  const signInTarget = authFailure ? signInHref() : undefined;
  const autoRetry = useAutoRetry({
    failing: Boolean(error) && !authFailure,
    pending: library.isFetching,
    retry: () => {
      void library.refetch();
    },
  });
  const listFailure = ((): IndexEmptyInput | undefined => {
    if (signInTarget) return signingIn ? undefined : { kind: 'sign-in', href: signInTarget };
    return { kind: 'error', product: productName(), connection: unreachable, reason: error, retry: autoRetry };
  })();
  const pluginFilters = usePluginSnapshot().filters;
  const includesOlder = Boolean(last?.archived);
  const replays = (first?.totals.replays ?? 0) + (includesOlder && last !== first ? (last?.totals.replays ?? 0) : 0);
  const suiteRows = (first?.totals.suites ?? 0) + (includesOlder && last !== first ? (last?.totals.suites ?? 0) : 0);

  // Feed changes cross-fade (feed-transition.ts).
  const changeSort = (next: Sort) => feedTransition(() => setSort(next));
  const changeRange = (next: LibraryRange) => switchTab(() => setRange(next));
  const changeKind = (next: IndexKind | undefined) => feedTransition(() => setKind(next));
  const changeProfile = (next?: string) => switchTab(() => setProfile(next));
  const probing = useRef(false);
  const rememberTab = (choice: TabChoice) => {
    probing.current = false;
    if (me) writeStorage(tabChoiceKey(me.id), choice);
  };
  const changeTab = (next: string | undefined) => {
    rememberTab(next === FOR_YOU ? FOR_YOU : 'all');
    switchTab(() => {
      setProfile(next === FOR_YOU ? undefined : next);
      setForMe(next === FOR_YOU);
    });
  };
  const update = <K extends keyof ReplayFilters>(key: K, value?: ReplayFilters[K]) =>
    feedTransition(() => setFilters((current) => withFilter(current, key, value)));
  /** A plugin filter's `x-*` param (registerIndexFilter); undefined or '' removes it. */
  const setParam = (param: string, value: string | undefined) =>
    feedTransition(() =>
      setFilters((current) => {
        const params = { ...current.params };
        if (value?.trim()) params[param] = value.trim().slice(0, 200);
        else delete params[param];
        return withFilter(current, 'params', Object.keys(params).length ? params : undefined);
      }),
    );
  const clear = () => {
    setQuery('');
    setRange({ ...DEFAULT_LIBRARY_RANGE });
    setShowEmpty(false);
    setKind(undefined);
    setProfile(undefined);
    setForMe(false);
    setFilters({});
  };
  /** The sheet's "Clear all": every filter except the search text. */
  const clearFilters = () =>
    feedTransition(() => {
      setKind(undefined);
      setForMe(false);
      setRange({ ...DEFAULT_LIBRARY_RANGE });
      setShowEmpty(false);
      setFilters((current) => (current.q ? { q: current.q } : {}));
    });
  const changeForMe = (next: boolean) => feedTransition(() => setForMe(next));
  const changeLinked = (id: string, value: string) => {
    const next = { ...storedLinked };
    if (value) next[id] = value;
    else delete next[id];
    writeStorage(LINKED_KEY, JSON.stringify(next));
    setLinked(next);
  };
  // The landing tab: a stored choice wins; otherwise For you, unless the link has its own view or For you comes up empty.
  const landed = useRef(false);
  useEffect(() => {
    if (!me || landed.current) return;
    landed.current = true;
    const explicit = [...new URLSearchParams(opened).keys()].some((key) => key !== 'sort');
    const canMatch = Boolean(me.email) || Object.keys(me.handles ?? {}).length > 0 || Object.keys(linked).length > 0;
    const landing = landingTab({ explicit, canMatch, stored: parseTabChoice(readStorage(tabChoiceKey(me.id))) });
    probing.current = landing.probe;
    if (landing.forYou) changeForMe(true);
  });
  useEffect(() => {
    if (!probing.current || !forMe || !entries || pending) return;
    probing.current = false;
    if (entries.length === 0) changeForMe(false);
  });

  const chooseView = (next: FeedView) => {
    if (next !== preferredView) feedTransition(() => setPreferredView(next), 'poster');
    writeStorage(VIEW_KEY, next);
    writePageCookie(VIEW_KEY, next, appBase());
  };
  const searchField = <CommandSearch value={query} onChange={setQuery} entries={entries} total={first?.totals.rows} compact={compact} />;
  // why: a refresh keeps the count it had on screen (ScopeCount); the header's hairline says a refresh is running.
  const refreshing = Boolean(entries) && !error && pending;
  let countState: ScopeCountState = 'ready';
  if (!entries) countState = 'loading';
  if (refreshing) countState = 'updating';
  if (error) countState = 'error';
  const count = <ScopeCount replays={entries ? replays : undefined} suites={suiteRows} shown={filtered} state={countState} />;
  const filterState = {
    filters,
    kind,
    hosts: first?.hosts ?? [],
    tags: first?.tags ?? [],
    range,
    setRange: changeRange,
    showEmpty,
    setShowEmpty,
    update,
    setParam,
    setKind: changeKind,
    clearFilters,
    ...(peopleOn
      ? {
          forMe,
          setForMe: changeForMe,
          handles: (me?.people?.handles ?? []).filter((handle) => !me?.handles?.[handle.id]),
          linked,
          setLinked: changeLinked,
        }
      : {}),
  };

  const profileInfo = profile ? profiles.find((item) => item.id === profile) : undefined;
  const tokens = activeFilterTokens(filterState, pluginFilters).map((token) => token.name);
  const narrowing = [
    rangeLabel(range),
    ...(profileInfo ? [profileInfo.label] : []),
    ...tokens.filter((name) => name !== `Date ${rangeLabel(range)}`),
  ];
  const searchText = filters.q?.trim() ?? '';
  const searchEverything = () =>
    feedTransition(() => {
      setKind(undefined);
      setForMe(false);
      setProfile(undefined);
      setRange({ kind: 'all' });
      setFilters((current) => (current.q ? { q: current.q } : {}));
    });
  // why: an empty view names what narrowed it (profile first, then each filter) so the way back is obvious.
  const emptyView = (): IndexEmptyInput | undefined => {
    if (!entries || entries.length > 0) return undefined;
    if (searchText) {
      const onClearSearch = () => {
        setQuery('');
        update('q');
      };
      return { kind: 'search', query: searchText, narrowing, onClearSearch, onSearchEverything: searchEverything };
    }
    if (!filtered && first?.emptyLibrary) return undefined;
    if (!filtered) return { kind: 'recent', range: rangeLabel(range) };
    if (profileInfo && !tokens.length) return { kind: 'profile', profile: profileInfo, onShowAll: () => changeProfile() };
    return tokens.length ? { kind: 'filtered', active: narrowing, onClearFilters: clear } : { kind: 'recent', range: rangeLabel(range) };
  };
  const empty = emptyView();
  // why: an empty library has nothing to filter, sort or lay out; its one action is the first upload (FirstRun).
  const firstRun = !error && !empty && entries?.length === 0;
  // why: the toolbar that appears with the first replay enters like a list item; on a normal load it is just there.
  const [leftFirstRun, setLeftFirstRun] = useState(false);
  if (firstRun && !leftFirstRun) setLeftFirstRun(true);

  const renderResults = () => {
    if ((error || signInTarget) && !stale) return <IndexEmpty input={listFailure} />;
    if (empty) return <IndexEmpty input={empty} onUpload={openUpload} />;
    if (!entries) return <FeedSkeleton view={view} />;
    if (!entries.length) return <FirstRun onUpload={openUpload} profiles={profiles.filter((item) => !item.builtIn)} />;
    return (
      <MeContext value={meContext}>
        <Feed entries={entries} view={view} grouped={sort.key === 'capturedAt'} query={filters.q?.trim() ?? ''} />
      </MeContext>
    );
  };

  return (
    <main className="index-shell" ref={shell} data-index-hydrated={hydrated ? '' : undefined}>
      {/* One sticky block: identity + search + actions, then the toolbar (profiles, active filters, filter, sort, layout). */}
      <div ref={toolbar} className="index-head">
        <Topbar
          root={<IndexIdentity />}
          {...(compact
            ? {
                phoneMenu: <IndexPhoneMenu {...(account ? { account } : {})} onUpload={openUpload} />,
              }
            : {})}
          actions={
            <>
              {searchField}
              <UploadReplay ref={upload} compact />
            </>
          }
        />
        {firstRun ? null : (
          <ScopeBar
            entering={leftFirstRun}
            count={count}
            lead={
              tabs.length || forYouTab ? (
                <ProfileSegments
                  profiles={tabs}
                  value={forMe ? FOR_YOU : profile}
                  counts={counts}
                  onChange={changeTab}
                  forYou={forYouTab}
                />
              ) : undefined
            }
          >
            <FailedChip pressed={Boolean(filters.errors)} onChange={(on) => update('errors', on ? true : undefined)} />
            {compact ? <FilterSheet {...filterState} /> : <FilterMenu {...filterState} />}
            <SortMenu sort={sort} onChange={changeSort} />
            {compact ? null : <ViewSwitch view={view} onChange={chooseView} />}
          </ScopeBar>
        )}
        <RefreshLine active={refreshing} />
      </div>

      <section className="index-body" aria-label="Replays" aria-busy={pending}>
        {/* Plugins' blocks above the list (registerIndexSection), given what the list shows. */}
        {items && !error ? <IndexSections summaries={items} /> : null}
        {stale ? <IndexEmpty input={{ kind: 'offline', connection: unreachable, retry: autoRetry }} /> : null}
        {renderResults()}
        {library.hasNextPage && !pending && !stale ? (
          <LibraryMore
            older={Boolean(last?.older && !last.next)}
            loading={library.isFetchingNextPage}
            failed={library.isFetchNextPageError}
            load={loadMore}
          />
        ) : null}
        {entries && !error ? <ExpiredReplays query={searchText} profile={profile} profiles={profiles} /> : null}
      </section>
      {dropOverlay}
    </main>
  );
}

/**
 * A compact filter: one trigger that reads "Host" while unset and "Host · 127.0.0.1" once set,
 * opening a listbox (shadcn Select over Base UI). Value lives in the URL like every other filter.
 */
export function FilterSelect<T extends string>({
  label,
  allLabel,
  value,
  options,
  onChange,
  className,
  bare,
}: {
  label: string;
  allLabel: string;
  value: T | undefined;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T | undefined) => void;
  className?: string;
  /** Show only the value ("All hosts", "example.com"); for places that label the control themselves. */
  bare?: boolean;
}) {
  const items: Array<{ value: T | null; label: string }> = [{ value: null, label: allLabel }, ...options];
  const current = options.find((option) => option.value === value);
  return (
    <Select items={items} value={value ?? null} onValueChange={(next) => onChange((next ?? undefined) as T | undefined)}>
      <SelectTrigger
        aria-label={`${label}: ${current?.label ?? allLabel}`}
        data-active={current ? '' : undefined}
        className={cn(
          'filter-trigger h-[30px] max-w-[220px] gap-1.5 border-[var(--line)] bg-transparent px-2 text-[var(--text-tertiary)] hover:bg-[var(--surface-hover)] data-active:border-[var(--line-strong)] data-active:text-[var(--text)] dark:bg-transparent dark:hover:bg-[var(--surface-hover)]',
          className,
        )}
      >
        {bare ? (
          <AnimatedText className="min-w-0 truncate" text={current?.label ?? allLabel} />
        ) : (
          <>
            <span>{label}</span>
            {current ? <AnimatedText className="filter-value" text={current.label} /> : null}
          </>
        )}
      </SelectTrigger>
      <SelectContent align="start" alignItemWithTrigger={false} className="w-auto min-w-40">
        {items.map((item) => (
          <SelectItem key={item.value ?? ''} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function withFilter<K extends keyof ReplayFilters>(filters: ReplayFilters, key: K, value: ReplayFilters[K] | undefined): ReplayFilters {
  const next = { ...filters };
  if (value === undefined || value === '') delete next[key];
  else next[key] = value;
  return next;
}

export { filtersFromSearch, searchFromFilters, storedView, renderedView, syncViewCookie } from './index/route-state.ts';

export {
  buildIndexEntries,
  DEFAULT_SORT,
  errorCount,
  type IndexEntry,
  type IndexKind,
  kindFromSearch,
  profileCounts,
  type Sort,
  sortEntries,
  sortFromSearch,
  type SortKey,
} from '../shared/library-entries.ts';
