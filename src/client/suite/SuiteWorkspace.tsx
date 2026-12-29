import { StateView } from '@/components/ui/state-view.tsx';
import { FailureShell, failureCopy, TRY_AGAIN } from '../routing/states.tsx';
import { SignInError, useSignInRedirect } from '../sign-in.tsx';
import { readSplitterSize, Splitter } from '../components/ui/splitter.tsx';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { plural } from '../plural.ts';
import { displayTitle } from '../display-title.ts';
import { AnimatedIcon } from '@/components/animated-icon.tsx';
import { useWindowKeydown } from '../hooks/use-window-keydown.ts';
import { insideOverlay } from '../hooks/use-viewer-keys.ts';
import { readStorage, writeStorage } from '../storage.ts';
import { PinIcon } from 'lucide-react';
import { Fragment, type KeyboardEvent, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, use, useRef, useState } from 'react';

import { Hint, IconButton } from '@/components/icon-button.tsx';
import { cssVars } from '../lib/css-vars.ts';
import { HoverGlide, useSlidingHighlight } from '@/components/sliding-highlight.tsx';
import { StatusLabel, type StatusTone } from '@/components/ui/status-label.tsx';
import { DropdownMenuGroup, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem } from '@/components/ui/dropdown-menu.tsx';

import { formatClock } from '../../shared/replay.ts';
import { type ReviewSuite, type ReviewSuiteIndexRun, suiteOverallStatus } from '../../shared/review-suite.ts';
import { productName } from '../config.ts';
import { prefetchReplay, replayQuery, type SuiteWithRuns, suiteQuery } from '../queries.ts';
import { setPageUrl } from '../routing/navigate.ts';
import { swapInPlace } from '../transitions/swap.ts';
import { indexReturnHref, replayInSuiteHref, suiteHref, suiteRunOf } from '../routing/links.ts';
import { shortcutFor, shortcutLabel } from '../shortcuts.ts';
import { MOBILE_QUERY, useMediaQuery } from '../media.ts';
import { Topbar } from '../Topbar.tsx';
import { EditedViewer } from '../Viewer.tsx';
import { editsQuery } from '../edits.ts';
import { ViewerSkeleton } from '../ViewerSkeleton.tsx';
import { LoadingPlayContext } from '../ViewerLoadingParts.tsx';
import { isEmptyOverview } from '../../shared/overview.ts';
import { useLoadingPlayKeys, useWantedRun } from '../hooks/use-play-intent.ts';
import { useRunPrefetch } from '../hooks/use-run-prefetch.ts';
import { PlayIntent } from './play-intent.ts';
import { useKeepSuite } from '../viewer/keep.ts';
import type { SuiteDetails } from '../viewer/ReplayInfo.tsx';
import type { InspectorTab } from '../viewer/context.ts';
import { CarriedFilters, createFilterCarry, SharedFilters } from '../viewer/carried-filters.ts';
import {
  colouredByTarget,
  comparisonRuns,
  initialRunReplayId,
  isExpired,
  neighbourReplayId,
  playableReplayId,
  positionedRuns,
  type RecordedRun,
  recordedRuns,
  type RunMetric,
  runRowMetrics,
  runSections,
  targetColours,
} from './runs.ts';
import { groupRuns, isGrouped, runHeadline } from '../../shared/suite-groups.ts';
import { GroupedRunList, deltaTone } from './GroupedRunList.tsx';
import { RunRail } from './RunRail.tsx';
import { railGroups } from './rail-groups.ts';
import { isPerformanceFocused } from '../../shared/performance-focus.ts';
import { mergeFocus } from '../../shared/run-focus.ts';
import { pageProfiles } from '../profiles.ts';
import { SuiteExpired } from './SuiteExpired.tsx';
import { compareDefaults, isComparisonView, suiteViewLayout } from '../compare/defaults.ts';
import { parseCompareSearch } from '../compare/compare-search.ts';
import { useComparedRunUrl } from '../hooks/use-compared-run-url.ts';
import { monograms, shortNames } from '../compare/tiles.ts';
import { usePanelMotion } from '../hooks/use-panel-motion.ts';
import { usePageView } from '../hooks/use-page-view.ts';
import { useLocationSearch } from '../hooks/use-location-search.ts';
import { hiddenReplayIds, playedRun, shownReplays, writeHiddenReplays } from '../compare/visibility.ts';
import { usePaletteSections } from '../hooks/use-command-palette.ts';
import { suiteRunsSection } from './palette-runs.ts';
import { suiteComparePage } from '../routing/pages.ts';

// why: intent and route preparation share this cache so a warmed comparison does not suspend for another frame.
const SuiteCompare = suiteComparePage.Component;

type WorkspaceRun = ReviewSuiteIndexRun & { duration?: number; position?: number };

/** A run whose recording did not load: gone for good (expired or removed), or worth another try. */
function RunUnavailable({ message }: { message: string }) {
  if (message === 'Replay not found')
    return <StateView kind="not-found" title="This run’s recording is gone" cause="It has expired or was removed." />;
  const { kind, title, cause, details } = failureCopy('run', message);
  return <StateView kind={kind} title={title} cause={cause} details={details} actions={{ primary: TRY_AGAIN }} />;
}

/** Run rows from `runDetails` when present, else from the plain runs (no per-run error counts then). */
/** What `pick` finds on the runs whose recording is shown, by replay id. */
function byShownReplay<T>(
  runs: readonly WorkspaceRun[],
  shown: ReadonlySet<string | undefined>,
  pick: (run: WorkspaceRun) => T | undefined,
) {
  const found: Record<string, T> = {};
  for (const run of runs) {
    const value = pick(run);
    if (value && run.replayId && shown.has(run.replayId)) found[run.replayId] = value;
  }
  return found;
}

function workspaceRuns(suite: SuiteWithRuns | undefined): WorkspaceRun[] {
  if (!suite) return [];
  const recordings = new Map(suite.runs.map((run) => [run.id, run.recording?.duration]));
  const rows: WorkspaceRun[] = suite.runDetails
    ? suite.runDetails.map((run) => {
        const duration = run.replay?.duration ?? recordings.get(run.id);
        return duration === undefined ? run : { ...run, duration };
      })
    : suite.runs.map(
        ({
          id,
          sequence,
          label,
          status,
          startedAt,
          finishedAt,
          replayId,
          recording,
          summary,
          focus,
          overview,
          group,
          target,
          measure,
          measureMs,
        }) => ({
          id,
          sequence,
          label,
          status,
          startedAt,
          ...(summary ? { summary } : {}),
          ...(focus?.length ? { focus } : {}),
          ...(overview && !isEmptyOverview(overview) ? { overview } : {}),
          ...(group ? { group } : {}),
          ...(target ? { target } : {}),
          ...(measure ? { measure } : {}),
          ...(measureMs === undefined ? {} : { measureMs }),
          ...(finishedAt ? { finishedAt } : {}),
          ...(replayId ? { replayId } : {}),
          ...(recording ? { duration: recording.duration } : {}),
        }),
      );
  return positionedRuns(rows, suite.baseline);
}

/** The suite's subject as a link (provider, address, label), when it names one. */
function subjectLink(suite: Pick<ReviewSuite, 'subject'>): SuiteDetails['subject'] {
  const { subject } = suite;
  return subject ? { provider: subject.provider, url: subject.url, label: subject.label ?? subject.ref ?? '' } : undefined;
}

function runErrors(run: ReviewSuiteIndexRun) {
  return (run.replay?.consoleErrors ?? 0) + (run.replay?.failedRequests ?? 0);
}

const ERROR_KIND = { console: 'Console error', request: 'Failed request' } as const;

/** What the run's first error was, for the count's tooltip; undefined for a summary that only has counts. */
function firstErrorTitle(run: ReviewSuiteIndexRun) {
  const first = run.replay?.firstError;
  return first ? `${ERROR_KIND[first.kind]}: ${first.message}` : undefined;
}

function sequenceLabel(run: Pick<ReviewSuiteIndexRun, 'sequence'>) {
  return String(run.sequence).padStart(2, '0');
}

/** The status words a row shows: the tone for a recording, else why there is none. */
function otherStatus(run: ReviewSuiteIndexRun, detailed: boolean) {
  if (playableReplayId(run, detailed)) return statusTone(run, detailed);
  return isExpired(run, detailed) ? 'Expired' : 'No recording';
}

function statusTone(run: ReviewSuiteIndexRun, detailed: boolean) {
  if (run.status === 'running') return 'running';
  // why: a run that failed before it recorded anything still failed; only a run yet to record is waiting.
  if (!playableReplayId(run, detailed)) return run.status === 'failed' ? 'failed' : 'waiting';
  return run.status;
}

/**
 * The suite workspace: a runs sidebar (collapsible to a slim rail, replaced by
 * a run switcher at ≤ 720 px) next to the full viewer for the selected run.
 * Switching runs swaps the replay in place and pushes history, so back and
 * forward move between runs.
 */
export function SuiteWorkspace({ id, replayId: initialReplayId }: { id: string; replayId?: string }) {
  // The suite renders from cache at once and refreshes in the background (window return, 30 s staleness), so new
  // runs show up; bundles come from the capped replay cache (queries.ts), so switching back is instant.
  const { data: suite, error: suiteFailure } = useQuery(suiteQuery(id));
  const error = suiteFailure ? suiteFailure.message : '';
  const [chosen, setSelected] = useState(initialReplayId);
  // `/s/<suite>` lands on the first failed run (else the first recording) until a run is picked.
  const landing = useMemo(
    () => (suite && !initialReplayId ? initialRunReplayId(workspaceRuns(suite), Boolean(suite.runDetails)) : undefined),
    [initialReplayId, suite],
  );
  const search = useLocationSearch();
  const hidden = hiddenReplayIds(search);
  const runs = useMemo(() => workspaceRuns(suite), [suite]);
  const detailed = Boolean(suite?.runDetails);
  const baseline = suite?.baseline;
  const playable = colouredByTarget(recordedRuns(runs, detailed), runs, baseline);
  const requested = chosen ?? landing;
  const candidates = comparisonRuns(playable, runs, requested, baseline, detailed);
  const visible = shownReplays(
    candidates.map((run) => ({ ...run, id: run.replayId })),
    hidden,
  );
  const selected = playedRun(requested, hidden, visible);
  const { data: bundle, error: bundleFailure } = useQuery({ ...replayQuery(selected ?? ''), enabled: Boolean(selected) });
  const bundleError = bundleFailure ? bundleFailure.message : '';
  // Runs show their saved edits too; a failed load shows the run as recorded.
  const edits = useQuery({ ...editsQuery(selected ?? ''), enabled: Boolean(selected) });
  const editsSettled = edits.data !== undefined || edits.isError;
  const viewerReady = Boolean(bundle && bundle.meta.id === selected && editsSettled);
  // An observed auth failure must win over cached suite, bundle or edit data.
  const authFailure = [suiteFailure, bundleFailure, edits.error].find((candidate) => candidate instanceof SignInError);
  const signingIn = useSignInRedirect(authFailure);
  const [tab, setTab] = useState<InspectorTab>();
  // why: like the tab, the inspector's search and filters stay put while the person moves between runs.
  const [filters] = useState(createFilterCarry);
  const shared = use(SharedFilters);
  const [collapsed, setRailPreference] = useState(() => readStorage('replays-runs-collapsed') === '1');
  const narrow = useMediaQuery(MOBILE_QUERY);
  const workspace = useRef<HTMLDivElement>(null);
  const panelMotion = usePanelMotion();
  const [sidebarWidth, setSidebarWidth] = useState(() => readSplitterSize('suite-sidebar-width', 256, 240, 400));

  // The landing run goes into the URL without adding a history entry, and is pinned so a background
  // refresh of the suite (a run that failed meanwhile) cannot move the viewer to another run.
  useEffect(() => {
    if (chosen || !landing) return;
    setPageUrl(`${replayInSuiteHref(landing, id)}${location.search}${location.hash}`);
    // oxlint-disable-next-line react/set-state-in-effect -- pins a value already on screen; no visible re-render
    setSelected(landing);
  }, [chosen, id, landing]);

  // why: retain every playable run for layout switching even when entry shows only the selected run.
  // why: a run of a comparison group is compared only with its own flow's other targets, never with every run of the suite.
  const stageRuns = candidates;
  const shownRuns = visible;
  const stageIds = shownRuns.map((run) => run.replayId).join(',');
  const view = usePageView({ replay: bundle, suiteProfile: suite?.profile, recordings: 1 });
  const performanceFocused = isPerformanceFocused({
    view: view.view.id,
    profiles: [pageProfiles().find((profile) => profile.id === suite?.profile)],
  });
  const defaults = compareDefaults({
    page: 'suite',
    recordings: stageRuns.length,
    viewLayout: suiteViewLayout(view),
  });
  const comparing = defaults.compare && isComparisonView(view);
  // why: only the comparison offers a way to bring a hidden run back, so the other views list every run.
  const hiddenIds = new Set(
    comparing ? stageRuns.filter((run) => !shownRuns.some((shown) => shown.id === run.replayId)).map((run) => run.replayId) : [],
  );
  const visibleRuns = runs.filter((run) => !run.replayId || !hiddenIds.has(run.replayId));

  // The run being switched to: the sidebar's selection moves at once, the viewer once its data is in (or after a
  // short wait), as one calm in-place transition (transitions/swap.ts).
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<string>();
  const target = pending ?? selected;
  // why: play pressed (or playing) around a switch goes to the run being switched to, and the latest switch wins.
  const [playIntent] = useState(() => new PlayIntent());
  const switchTo = useCallback(
    (replayId: string | undefined, instant = false) => {
      setPending(replayId);
      if (replayId) playIntent.switching(replayId);
      swapInPlace(
        () => {
          setSelected(replayId);
          setPending(undefined);
          playIntent.settled();
        },
        replayId
          ? Promise.all([queryClient.query(replayQuery(replayId)), queryClient.query(editsQuery(replayId)).catch(() => undefined)])
          : Promise.resolve(),
        { instant },
      );
    },
    [playIntent, queryClient],
  );

  useEffect(() => {
    const onPop = () => {
      const route = suiteRunOf(location.pathname);
      if (route?.suiteId !== id) return;
      if (comparing) setSelected(route.replayId);
      else switchTo(route.replayId);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [comparing, id, switchTo]);

  // why: until the viewer is up, its stand-in's play button and Space / K ask for play, and a failed run drops the request.
  const wantedRun = useWantedRun(playIntent);
  const toggleLoadingPlay = () => {
    if (!selected) return;
    if (playIntent.getWanted() === selected) playIntent.cancel();
    else playIntent.request(selected);
  };
  useLoadingPlayKeys(playIntent, selected, bundleError ? 'failed' : viewerReady || comparing ? 'ready' : 'loading');

  const comparedAddress = useComparedRunUrl(
    parseCompareSearch(search, '', defaults.layout).layout,
    stageRuns.map((run) => run.replayId).join(','),
    shared?.leaveRun,
  );

  const select = (replayId: string | undefined, instant = false) => {
    if (!replayId || replayId === target) return;
    if (comparing) {
      const comparedUrl = comparedAddress(`${replayInSuiteHref(replayId, id)}${location.search}`, replayId);
      setPageUrl(comparedUrl, { push: true });
      setSelected(replayId);
      return;
    }
    const next = new URL(replayInSuiteHref(replayId, id), location.href);
    const linkedFilters = shared ? shared.leaveRun() : new URLSearchParams(location.search).get('filters');
    if (linkedFilters) next.searchParams.set('filters', linkedFilters);
    // why: outside the comparison every run is listed, so picking one that was hidden there shows it.
    next.search = writeHiddenReplays(
      next.search,
      hiddenReplayIds(location.search).filter((hiddenId) => hiddenId !== replayId),
    );
    setPageUrl(next, { push: true });
    switchTo(replayId, instant);
  };

  useWindowKeydown((event) => {
    const action = shortcutFor(event, event.target instanceof HTMLElement ? event.target : null);
    if (action !== 'next-run' && action !== 'previous-run') return;
    if (comparing || document.querySelector('[role="dialog"]')) return;
    event.preventDefault();
    select(neighbourReplayId(visibleRuns, target, action === 'next-run' ? 1 : -1, detailed), event.repeat);
  });

  useRunPrefetch(
    visibleRuns.flatMap((item) => playableReplayId(item, detailed) ?? []),
    selected,
    viewerReady && Boolean(suite),
  );

  useEffect(() => {
    if (suite) document.title = `${suite.title} · ${productName()}`;
  }, [suite]);

  const switchRail = () => {
    if (workspace.current) panelMotion(workspace.current, 'columns');
    writeStorage('replays-runs-collapsed', collapsed ? '0' : '1');
    setRailPreference(!collapsed);
  };
  useWindowKeydown((event) => {
    if (narrow || event.defaultPrevented || event.repeat || insideOverlay(event.target)) return;
    if (shortcutFor(event, event.target instanceof HTMLElement ? event.target : null) !== 'switch-runs') return;
    event.preventDefault();
    switchRail();
  });

  // Memoised props for the viewer's (memo) header, so inspector tab switches do not re-render it.
  const backHref = useMemo(() => indexReturnHref(), []);
  const suiteDetails: SuiteDetails | undefined = (() => {
    if (!suite) return undefined;
    const subject = subjectLink(suite);
    const run = runs.find((item) => item.replayId === selected);
    const runFocus = run?.focus;
    // why: every compared run's markers apply to every side, so the baseline marks and counts what the PR run points at.
    const compared = comparing
      ? mergeFocus(runs.filter((item) => item.replayId && stageIds.split(',').includes(item.replayId)).map((item) => item.focus))
      : [];
    // why: only the selected and compared runs' specs travel, since each can be a few KiB and the rest are never drawn.
    const shown = new Set(comparing ? [selected, ...stageIds.split(',')] : [selected]);
    const overviews = byShownReplay(runs, shown, (item) => item.overview);
    const summaries = byShownReplay(runs, shown, (item) => item.summary);
    return {
      title: suite.title,
      href: suiteHref(id),
      ...(subject ? { subject } : {}),
      ...(suite.summary ? { suiteSummary: suite.summary } : {}),
      ...(Object.keys(summaries).length ? { summaries } : {}),
      ...(runFocus?.length ? { runFocus } : {}),
      ...(compared.length ? { comparedFocus: compared } : {}),
      ...(Object.keys(overviews).length ? { overviews } : {}),
    };
  })();
  const keep = useKeepSuite(id);
  usePaletteSections('suite', () => [suiteRunsSection(visibleRuns, detailed, selected, (replayId) => select(replayId))]);
  // Phones: no sidebar; the title is the run switcher (tap "Run 1 of 2 · label ⌄").
  const runMenu = suite && narrow ? <RunMenuItems runs={visibleRuns} detailed={detailed} selected={target} onSelect={select} /> : undefined;

  const run = runs.find((item) => item.replayId === selected);
  const runTitle = run?.label;
  const headline = useMemo(() => {
    const line = run ? runHeadline(visibleRuns, run, baseline) : undefined;
    return line ? <RunHeadlineLine line={line} /> : undefined;
  }, [baseline, run, visibleRuns]);
  // The run title shown before this one: switching runs remounts the viewer, and its title morphs from this.
  const shownTitle = bundle && bundle.meta.id === selected ? runTitle : undefined;
  const [titles, setTitles] = useState<{ current?: string; previous?: string }>({});
  if (shownTitle && shownTitle !== titles.current)
    setTitles({ current: shownTitle, ...(titles.current ? { previous: titles.current } : {}) });
  // Phones hide the runs sidebar, so the run's place in the suite rides along as a muted prefix.
  const playableRuns = visibleRuns.flatMap((item) => playableReplayId(item, detailed) ?? []);
  const runIndex = playableRuns.indexOf(selected ?? '');
  const runPrefix = narrow && runIndex >= 0 ? `Run ${runIndex + 1} of ${playableRuns.length}` : undefined;
  const tone = run ? statusTone(run, detailed) : undefined;
  const runStatus = tone ? <RunStatusChip tone={tone} /> : undefined;

  if (signingIn) return <ViewerSkeleton suite label="Signing in" />;
  if (authFailure || (error && !suite)) {
    const message = authFailure?.message ?? error;
    return <FailureShell thing="review suite" failure={authFailure ?? message} details={`${message} · ${id}`} />;
  }

  // Until the suite itself has loaded, the whole workspace is a skeleton (sidebar included), so the sidebar never
  // pops in beside an already-drawn run.
  if (!suite) return <ViewerSkeleton suite label="Loading review suite" />;

  return (
    <div
      ref={workspace}
      className="suite-workspace"
      data-rail={collapsed || undefined}
      data-narrow={narrow || undefined}
      style={!narrow && !collapsed ? { gridTemplateColumns: `${sidebarWidth}px 0 minmax(0, 1fr)` } : undefined}
    >
      {/* First in the page, ahead of the runs sidebar, so one Tab reaches it. */}
      <a className="skip-link" href="#replay-player">
        Skip to replay
      </a>
      {!narrow ? (
        <SuiteSidebar
          suite={suite}
          runs={visibleRuns}
          recorded={playable.filter((item) => !hiddenIds.has(item.replayId))}
          detailed={detailed}
          selected={target}
          collapsed={collapsed}
          onSelect={select}
          onSwitch={switchRail}
          keep={keep}
          performanceFocused={performanceFocused}
        />
      ) : null}
      {!narrow && !collapsed ? (
        <Splitter
          orientation="vertical"
          side="start"
          value={sidebarWidth}
          min={240}
          max={400}
          defaultValue={256}
          onChange={setSidebarWidth}
          onPreview={setSidebarWidth}
          storageKey="suite-sidebar-width"
          label="Resize runs sidebar"
          className="suite-sidebar-split"
        />
      ) : null}

      <div className="suite-viewer">
        <CarriedFilters value={filters}>
          {comparing && selected ? (
            <Suspense fallback={<ViewerSkeleton label="Loading runs" comparing={defaults.layout === 'grid' ? stageRuns.length : 0} />}>
              <SuiteCompare
                /* why: the runs sidebar (desktop) and the title run menu (phone) already switch runs; colour frames mark
                   the focused tile. The CompareSummary strip belongs on standalone Compare — on a phone with many runs
                   it wraps into an unreadable pile of clocks and deltas above the player. */
                hideCompareSummary
                runs={stageRuns}
                fallback={defaults.layout}
                focus={selected}
                onFocus={select}
                page={{
                  ...(runTitle ? { title: runTitle } : {}),
                  ...(runStatus ? { status: runStatus } : {}),
                  ...(suiteDetails ? { suite: suiteDetails } : {}),
                  ...(runMenu ? { titleMenu: runMenu } : {}),
                  ...(headline ? { headline } : {}),
                  backHref,
                  skipLink: false,
                  ...(tab ? { initialTab: tab } : {}),
                  onTabChange: setTab,
                  suiteProfile: suite?.profile,
                }}
              />
            </Suspense>
          ) : viewerReady && bundle ? (
            <EditedViewer
              key={bundle.meta.id}
              bundle={bundle}
              edits={edits.data}
              {...(runTitle ? { title: runTitle } : {})}
              {...(runPrefix ? { prefix: runPrefix } : {})}
              {...(runStatus ? { status: runStatus } : {})}
              {...(suiteDetails ? { suite: suiteDetails } : {})}
              {...(runMenu ? { titleMenu: runMenu } : {})}
              {...(headline ? { headline } : {})}
              {...(titles.previous && titles.previous !== runTitle ? { titleFrom: titles.previous } : {})}
              backHref={backHref}
              skipLink={false}
              {...(tab ? { initialTab: tab } : {})}
              onTabChange={setTab}
              suiteProfile={suite?.profile}
              playIntent={playIntent}
            />
          ) : bundleError ? (
            <main className="app-shell">
              <Topbar
                title={runTitle ?? suite?.title ?? 'Review suite'}
                {...(runPrefix ? { prefix: runPrefix } : {})}
                backHref={backHref}
                compact={narrow}
                {...(runMenu ? { titleMenu: runMenu } : {})}
              />
              <RunUnavailable message={bundleError} />
            </main>
          ) : !selected && playable.length === 0 ? (
            <main className="app-shell">
              <Topbar title={suite.title} backHref={backHref} compact={narrow} />
              {runs.some((item) => isExpired(item, detailed)) ? (
                <SuiteExpired replayIds={runs.flatMap((item) => (item.replayId ? [item.replayId] : []))} />
              ) : (
                <StateView kind="empty" title="No recordings yet" cause="Runs appear here as the review uploads them." />
              )}
            </main>
          ) : (
            <LoadingPlayContext value={{ wanted: wantedRun === selected, toggle: toggleLoadingPlay }}>
              <ViewerSkeleton label="Loading run" />
            </LoadingPlayContext>
          )}
        </CarriedFilters>
      </div>
    </div>
  );
}

function SuiteSidebar({
  suite,
  runs,
  recorded,
  detailed,
  selected,
  collapsed,
  onSelect,
  onSwitch,
  keep,
  performanceFocused,
}: {
  suite: SuiteWithRuns;
  runs: WorkspaceRun[];
  recorded: RecordedRun[];
  detailed: boolean;
  selected: string | undefined;
  collapsed: boolean;
  onSelect: (replayId: string | undefined) => void;
  onSwitch: () => void;
  keep: ReturnType<typeof useKeepSuite>;
  performanceFocused: boolean;
}) {
  const overall = suiteOverallStatus(runs);
  const duration = runs.reduce((total, run) => total + (run.duration ?? 0), 0);
  const list = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();
  const subject = subjectLink(suite);
  const selectedIndex = runs.findIndex((run) => playableReplayId(run, detailed) === selected);
  const colours = new Map(recorded.map((run) => [run.replayId, run.colour]));
  const branches = targetColours(runs, suite.baseline);
  const grouped = !collapsed && isGrouped(runs);
  const names = shortNames(runs.map((run) => run.label));
  const marks = monograms(names);
  const { highlight, place } = useSlidingHighlight(list, { selector: '[aria-current="page"]', index: selectedIndex });
  // After the current run changes (or the rail collapses), slide the one highlight to it.
  useLayoutEffect(() => {
    place();
    // `place` reads refs only.
    // oxlint-disable-next-line react/exhaustive-deps
  }, [selectedIndex, collapsed]);

  // The neighbours J / Shift+J reach, so their tooltips can show the key.
  const nextRunId = neighbourReplayId(runs, selected, 1, detailed);
  const previousRunId = neighbourReplayId(runs, selected, -1, detailed);
  // ↑/↓ and J/K move between runs while the run list is active.
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const step = event.key === 'ArrowDown' || event.key === 'j' ? 1 : event.key === 'ArrowUp' || event.key === 'k' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    event.stopPropagation();
    const next = neighbourReplayId(runs, selected, step, detailed);
    onSelect(next);
    if (next) requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`[data-replay-id="${CSS.escape(next)}"]`)?.focus());
  };

  // why: one item for both rails, so the flat and the grouped slim rail keep the same button, hint and label.
  // `branch` is the colour of the run's target on the Compare legend: the slim rail then shows that square, not a mark.
  const runItem = (run: WorkspaceRun, mark: string, name: string, branch?: number) => {
    const errors = runErrors(run);
    const playable = playableReplayId(run, detailed);
    const expired = isExpired(run, detailed);
    const tone = statusTone(run, detailed);
    const current = playable !== undefined && playable === selected;
    const colour = branch ?? (playable ? colours.get(playable) : undefined);
    const content = collapsed ? (
      <span className="run-monogram" data-branch={branch === undefined ? undefined : true} aria-hidden="true">
        {branch === undefined ? mark : <span className="run-branch" />}
        <span className={`status-dot tone-${tone}`} />
      </span>
    ) : (
      <RunCopy
        run={run}
        name={name}
        status={playable ? tone : expired ? 'Expired' : 'No recording'}
        tone={tone}
        metrics={runRowMetrics(run, performanceFocused)}
      />
    );
    const label = `Run ${sequenceLabel(run)}: ${run.label}, ${tone}${errors ? `, ${plural(errors, 'error')}` : ''}${playable ? '' : expired ? ', recording expired' : ', no recording'}`;
    return playable ? (
      <Hint
        label={run.label}
        disabled={!collapsed}
        side="right"
        {...(playable && playable === nextRunId
          ? { shortcut: shortcutLabel('next-run') }
          : playable && playable === previousRunId
            ? { shortcut: shortcutLabel('previous-run') }
            : {})}
      >
        <button
          type="button"
          className="suite-run-item"
          data-replay-id={playable}
          style={cssVars({ '--run-colour': `var(--tile-${colour}, var(--text-tertiary))` })}
          aria-current={current ? 'page' : undefined}
          aria-label={label}
          tabIndex={current || (!selected && run === runs[0]) ? 0 : -1}
          onPointerEnter={() => void prefetchReplay(queryClient, playable)}
          onFocus={() => void prefetchReplay(queryClient, playable)}
          onClick={() => onSelect(playable)}
          onKeyDown={onKeyDown}
        >
          {content}
        </button>
      </Hint>
    ) : (
      <div
        className="suite-run-item"
        aria-disabled="true"
        title={label}
        style={colour === undefined ? undefined : cssVars({ '--run-colour': `var(--tile-${colour}, var(--text-tertiary))` })}
      >
        {content}
        {collapsed ? <span className="visually-hidden">{label}</span> : null}
      </div>
    );
  };

  return (
    <aside className="suite-sidebar" aria-label="Review suite">
      <div className="suite-sidebar-head">
        {collapsed ? null : (
          <div className="suite-sidebar-title">
            <h2 title={suite.title}>{displayTitle({ title: suite.title, sources: subject && [subject] })}</h2>
          </div>
        )}
        <IconButton
          label={collapsed ? 'Expand runs sidebar' : 'Collapse runs sidebar'}
          tooltipSide="right"
          size="icon-sm"
          shortcut={shortcutLabel('switch-runs')}
          aria-keyshortcuts={shortcutLabel('switch-runs')}
          className="suite-rail-switch"
          onClick={onSwitch}
        >
          <AnimatedIcon name={collapsed ? 'panel-left-open' : 'panel-left-close'} />
        </IconButton>
        {collapsed ? null : (
          <>
            <p className="suite-sidebar-overview">
              <span className="suite-sidebar-status">
                <span className={`status-dot tone-${overall.toLowerCase()}`} aria-hidden="true" />
                {overall}
              </span>
              <span className="suite-sidebar-count">{plural(runs.length, 'run')}</span>
              <span className="suite-sidebar-duration" title="Total recording duration">
                {formatClock(duration)} total
              </span>
            </p>
            {keep.kept ? (
              <p className="suite-sidebar-meta suite-kept" data-testid="suite-kept">
                <PinIcon aria-hidden="true" />
                Kept by {keep.retention?.kept?.by ?? 'someone'}
              </p>
            ) : null}
          </>
        )}
      </div>
      <div ref={list} className="suite-run-list" role="list" aria-label="Runs">
        <HoverGlide container={list} itemSelector=".suite-run-item" />
        <div ref={highlight} className="sliding-highlight" aria-hidden="true" />
        {grouped ? (
          <GroupedRunList
            groups={groupRuns(runs, suite.baseline)}
            detailed={detailed}
            selected={selected}
            colours={colours}
            onSelect={onSelect}
            onKeyDown={onKeyDown}
            statusOf={(run) => statusTone(run, detailed)}
            renderOtherRow={(run, name) => (
              <RunCopy
                run={run}
                name={name}
                status={otherStatus(run, detailed)}
                tone={statusTone(run, detailed)}
                metrics={runRowMetrics(run, performanceFocused)}
              />
            )}
          />
        ) : null}
        {grouped ? null : collapsed && isGrouped(runs) ? (
          <RunRail
            groups={railGroups(runs)}
            selected={selected}
            replayIdOf={(run) => playableReplayId(run, detailed)}
            toneOf={(run) => statusTone(run, detailed)}
            renderRun={(run, mark) => runItem(run, mark, run.label, run.target === undefined ? undefined : branches.get(run.target))}
          />
        ) : (
          runs.map((run, index) => (
            <div role="listitem" key={run.id}>
              {runItem(run, marks[index] ?? String(index + 1), names[index] ?? run.label)}
            </div>
          ))
        )}
      </div>
    </aside>
  );
}

/** The run view's one line: what the run measured and how it compares with the baseline. */
function RunHeadlineLine({ line }: { line: NonNullable<ReturnType<typeof runHeadline>> }) {
  return (
    <p className="run-headline" data-testid="run-headline">
      <strong>{line.lead}</strong>
      {line.median ? <span>{line.median}</span> : null}
      {line.baseline ? <span data-tone={deltaTone(line.baseline.delta)}>{line.baseline.text}</span> : null}
    </p>
  );
}

/** One expanded sidebar row: the run's colour swatch, name, duration, status and error count. */
function RunCopy({
  run,
  name,
  status,
  tone,
  metrics,
}: {
  run: WorkspaceRun;
  name: string;
  status: string;
  tone: string;
  metrics: RunMetric[] | undefined;
}) {
  const errors = runErrors(run);
  return (
    <>
      <span className="run-swatch" aria-hidden="true" />
      <span className="run-copy">
        <span className="run-label" title={run.label}>
          {name}
        </span>
        {run.duration !== undefined ? <span className="run-duration">{formatClock(run.duration)}</span> : null}
        <span className="run-meta">
          <span className={`run-status tone-${tone}`}>{status}</span>
          {errors > 0 ? (
            <span className="run-errors" title={firstErrorTitle(run)}>
              {plural(errors, 'error')}
            </span>
          ) : null}
        </span>
        {metrics ? <RunPerf metrics={metrics} /> : null}
      </span>
    </>
  );
}

/** A performance-focused suite's comparison row: only what the run recorded. */
function RunPerf({ metrics }: { metrics: RunMetric[] }) {
  return (
    <span className="run-perf" data-testid="run-perf">
      {metrics.map((metric) => (
        <span key={metric.id} data-verdict={metric.verdict}>
          {metric.label} <strong>{metric.value}</strong>
        </span>
      ))}
      {metrics.length === 0 ? <span>No performance data</span> : null}
    </span>
  );
}

const TONE_LABELS: Record<string, string> = {
  failed: 'Failed',
  passed: 'Passed',
  running: 'Running',
  partial: 'Partial',
  waiting: 'No recording',
};

const STATUS_TONES: Record<string, StatusTone> = { passed: 'success', partial: 'warning', failed: 'danger', running: 'accent' };

/** The topbar's run result: a dot and a word, never a bordered pill (the row's one strong mark); failures read first. */
function RunStatusChip({ tone }: { tone: string }) {
  return (
    <StatusLabel tone={STATUS_TONES[tone] ?? 'neutral'} strong={tone === 'failed' || tone === 'partial'} data-testid="run-status">
      {TONE_LABELS[tone] ?? tone}
    </StatusLabel>
  );
}

/** Phones: the run picker, as a labelled radio group in the menu the topbar title opens; a grouped suite's runs sit under their group's name. */
function RunMenuItems({
  runs,
  detailed,
  selected,
  onSelect,
}: {
  runs: WorkspaceRun[];
  detailed: boolean;
  selected: string | undefined;
  onSelect: (replayId: string | undefined) => void;
}) {
  const playable = runs.filter((run) => playableReplayId(run, detailed));
  const index = playable.findIndex((run) => run.replayId === selected);
  return (
    <DropdownMenuGroup>
      <DropdownMenuLabel>
        Run {index + 1} of {playable.length}
      </DropdownMenuLabel>
      <DropdownMenuRadioGroup value={selected ?? ''} onValueChange={(value) => onSelect(String(value))}>
        {runSections(runs).map((section) => {
          const items = section.runs.map((run) => (
            <DropdownMenuRadioItem
              key={run.id}
              value={playableReplayId(run, detailed) ?? `missing-${run.id}`}
              disabled={!playableReplayId(run, detailed)}
              closeOnClick
              className="run-picker-item"
            >
              <span className="run-seq">{sequenceLabel(run)}</span>
              <span className="run-picker-label">{run.label}</span>
              {isExpired(run, detailed) ? <span className="run-picker-expired">Expired</span> : null}
              <span className={`status-dot tone-${statusTone(run, detailed)}`} aria-hidden="true" />
            </DropdownMenuRadioItem>
          ));
          return section.name === undefined ? (
            <Fragment key="runs">{items}</Fragment>
          ) : (
            <DropdownMenuGroup key={section.name} data-testid="run-picker-section">
              <DropdownMenuLabel className="run-picker-section">{section.name}</DropdownMenuLabel>
              {items}
            </DropdownMenuGroup>
          );
        })}
      </DropdownMenuRadioGroup>
    </DropdownMenuGroup>
  );
}
