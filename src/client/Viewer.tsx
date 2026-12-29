import { useReplayDeletion } from './hooks/use-replay-deletion.tsx';
import { useRunPlayIntent } from './hooks/use-play-intent.ts';
import type { PlayIntent } from './suite/play-intent.ts';
import { usePanelMotion } from './hooks/use-panel-motion.ts';
import { usePluginShortcuts } from './hooks/use-plugin-shortcuts.ts';
import { useHasKeyboard } from './hooks/use-has-keyboard.ts';

import { usePluginEvents } from './hooks/use-plugin-events.ts';
import { AnimatedIcon } from '@/components/animated-icon.tsx';
import {
  type CSSProperties,
  lazy,
  memo,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import {
  applyEdits,
  type EditTimeline,
  editListOf,
  editTimeline,
  editsVersion,
  isEmptyEdits,
  type ReplayHighlight,
  type StoredReplayEdits,
  withoutStepNames,
} from '../shared/edits.ts';
import { projectHighlights } from '../shared/highlights.ts';
import type { PlaybackEffects } from '../shared/effects.ts';
import type { ReplayMusic } from '../shared/music.ts';
import { formatClock, isFailedRequest, isVideoReplay, type ReplayBundle } from '../shared/replay.ts';
import { StatusLabel } from '@/components/ui/status-label.tsx';
import { editingEnabled } from './config.ts';
import { FeatureProviders } from './plugins/features.tsx';
import { EditCaption } from './edit-caption.tsx';
import { hasOverviewContent } from './viewer/overview/has-content.ts';
import { StepCaption } from './viewer/StepCaption.tsx';
import type { LoadedEdits } from './edits.ts';
import { useStepRenamer } from './hooks/use-step-renamer.ts';
import { labelledSteps, StepRenamingContext, useStepRenaming } from './viewer/step-rename-context.ts';
import { editHref } from './routing/links.ts';
import { savedAgo } from './editor/state.ts';
import { clearHandoff, peekHandoff } from './editor/handoff.ts';
import { copyText } from './clipboard.ts';
import { notify as showToast } from './toast.ts';
import { compareWith } from './compare/open.ts';
import { cachedReplays, compareSection } from './compare/palette-compare.ts';
import { betaMalleable } from './malleable/flag.ts';
import { pageProfiles, replayProfile } from './profiles.ts';
import { isPerformanceFocused } from '../shared/performance-focus.ts';
import { frameBands } from './viewer/performance/frames.ts';
import { openWorkshop } from './malleable/ui-state.ts';
import { PluginContexts, usePluginContexts, usePluginMenu } from './plugins/PluginUi.tsx';
import { collectErrors, nextError, previousError, type ReplayError } from './issues.ts';
import { parsePermalink, stepPermalink, timePermalink } from './permalink.ts';
import { appPlaybackSpeed } from './viewer/playback-speeds.ts';
import { type Playback, PlayerContext, playerOptions, ReplayController, usePlayer } from './player.ts';
import { shortcutFor, shortcutLabel } from './shortcuts.ts';
import { nextStepIndex, previousStepIndex } from './timeline.ts';
import { type InspectorTab, useViewer, type ViewerActions, ViewerContext } from './viewer/context.ts';
import { useDownloadMenu } from './viewer/DownloadVideo.tsx';
import { copyLinkItems, EditButton, ActionsBar } from './viewer/TopbarActions.tsx';
// The caption's look is shared with exported videos (render page); the viewer must load it itself.
import './step-caption.css';
import { Inspector, type InspectorPeer, type MobilePanel } from './viewer/Inspector.tsx';
import type { OverviewSide } from './viewer/overview/glance/OverviewTab.tsx';
import type { InspectorColumn } from './viewer/SplitPanels.tsx';
import { clampInspectorHeight } from './viewer/inspector-size.ts';
import { MOBILE_QUERY, STACKED_QUERY, useMediaQuery } from './media.ts';
import { canFoldPanel } from './lib/phone-sheet.ts';
import { ShortcutSheet } from './viewer/ShortcutSheet.tsx';
import { savedStepsWidth, StepRail } from './viewer/StepRail.tsx';
import { InspectorSplit, RailEdgeTab, RailSplit } from './viewer/ViewerSplits.tsx';
import { usePageView } from './hooks/use-page-view.ts';
import { useQuietPlaying } from './hooks/use-quiet-chrome.ts';
import { useWindowKeydown } from './hooks/use-window-keydown.ts';
import { previewsDefaultOverview, useOverviewDoc } from './hooks/use-overview-doc.ts';
import { useViewerKeys } from './hooks/use-viewer-keys.ts';
import { usePaletteSections } from './hooks/use-command-palette.ts';
import { viewerPaletteSections } from './viewer/palette-items.ts';
import { useViewState } from './hooks/use-view-state.ts';
import { useDockGrow } from './hooks/use-dock-grow.ts';
import { pageViews } from './views/catalog.ts';
import { resolvePageView } from './views/page-view.ts';
import { cycleView, switcherViews, viewDefaults } from './views/resolve.ts';
import { viewSettingKey } from './views/settings.ts';
import { ResetViewItem, type ViewChoice, ViewMenuItems } from './views/ViewSwitcher.tsx';
// oxlint-disable-next-line import/no-unassigned-import -- why: the viewer's layout tokens and seams load with the lazy viewer chunk.
import './viewer/viewer-layout.css';
import { VideoStage, VideoTracks } from './viewer/VideoTracks.tsx';
import { videoTracksLayout } from './video-tracks.ts';
import { activeStepIndex, Transport } from './viewer/Transport.tsx';
import { PlayerStage } from './viewer/PlayerStage.tsx';
import { FullscreenButton } from './viewer/FullscreenButton.tsx';
import { usePlayerFullscreen } from './hooks/use-player-fullscreen.ts';

import { Topbar, type TopbarMenuItem } from './Topbar.tsx';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu.tsx';
import { SourceChip, topbarSource } from './viewer/SourceChip.tsx';
import { readStorage, writeStorage } from './storage.ts';
import { ReplayInfoButton, type SuiteDetails } from './viewer/ReplayInfo.tsx';
import { DesktopHeader } from './viewer/DesktopHeader.tsx';
import { SpeedHud, SkipIndicator } from './viewer/PlaybackNotices.tsx';
import { setPageUrl } from './routing/navigate.ts';
import { focusTests } from '../shared/run-focus.ts';
import { focusSpots } from './viewer/focus-marks.ts';

// Beta (beta.malleable): the plugin workshop and prompts. Never requested with the flag off.
const MalleableHost = lazy(() => import('./malleable/MalleableHost.tsx'));
// why: a headline (and its tiles' code and styles) loads only for views that list one.
const ViewHeadline = lazy(() => import('./views/Headline.tsx').then((module) => ({ default: module.ViewHeadline })));
const ComparePicker = lazy(() => import('./compare/ComparePicker.tsx').then((module) => ({ default: module.ComparePicker })));

const CAPTION_NUMBERS_KEY = 'replays-caption-numbers';
/** A folded panel keeps just its tab row (36 px) and the hairline above it. */
/** An expanded request grows a shorter desktop panel to this share of the window… */
const REQUEST_PANEL_SHARE = 0.45;
/** …but never so far that the player gets less than this share of the viewer's height. */
const MIN_PLAYER_SHARE = 0.4;

export function Viewer({
  bundle,
  title,
  prefix,
  status,
  suite,
  initialTab,
  onTabChange,
  menu,
  titleMenu,
  titleFrom,
  backHref,
  skipLink = true,
  edited,
  effects,
  music,
  timeline,
  highlights,
  sourceBundle = bundle,
  player: sharedPlayer,
  stage,
  headerActions,
  inspectorScope,
  inspectorPeers,
  inspectorColumns,
  inspectorSides,
  comparing,
  stageSize,
  onCompareWith,
  suiteProfile,
  compareSummary,
  headline,
  playIntent,
}: {
  bundle: ReplayBundle;
  /** Original diagnostics for the waterfall's measured spans when playback has saved edits. */
  sourceBundle?: ReplayBundle;
  /** Saved edits' timeline (source ↔ edited time) when they are applied: comments are anchored to source time. */
  timeline?: EditTimeline;
  /** Saved playback navigation annotations, stored on the source timeline. */
  highlights?: ReplayHighlight[];
  /** Zoom, blur and captions from the saved edits, on this bundle's timeline. */
  effects?: PlaybackEffects;
  /** The saved edits' background music; only with the edited version on screen. */
  music?: ReplayMusic;
  /** The replay has saved edits: who and when, whether the original is on screen, and the switch between them. */
  edited?: EditedState;
  /** Overrides the recording title in the topbar (the suite workspace shows the run label). */
  title?: string;
  /** Muted text before the title, e.g. "Run 2 of 2" on phones where the runs sidebar is hidden. */
  prefix?: string;
  /** The topbar's status chip; defaults to the error count (or "Imported"). The suite passes the run status. */
  status?: ReactNode;
  /** The review suite this run belongs to, for the details popover. */
  suite?: SuiteDetails;
  initialTab?: InspectorTab | undefined;
  onTabChange?: (tab: InspectorTab) => void;
  /** Extra items for the topbar's "More" menu. */
  menu?: ReactNode;
  /** Phones: the title opens this menu (the suite workspace's run switcher). */
  titleMenu?: ReactNode;
  /** The title this page replaces (the previous suite run's): the top bar's title morphs from it. */
  titleFrom?: string | undefined;
  /** Where the topbar's back arrow goes (defaults to the index with its last filters). */
  backHref?: string;
  /** False when the page already starts with its own skip link (the suite workspace, whose runs sidebar comes first). */
  skipLink?: boolean;
  /** Compared recordings' shared clock, scoped to `bundle` (the focused one): it replaces this replay's own player. */
  player?: Playback;
  /** In place of the player stage: the compared recordings' tiles. */
  stage?: ReactNode;
  /** Before the header's icon actions: the comparison's layout switch. */
  headerActions?: ReactNode;
  /** In the inspector's tab row: which compared recording the panels describe. */
  inspectorScope?: ReactNode;
  /** The other compared recordings: Network and Performance say how each one went beside this one. */
  inspectorPeers?: readonly InspectorPeer[];
  /** Wide compare: one diagnostics column per recording. */
  inspectorColumns?: readonly InspectorColumn[] | undefined;
  /** Comparing: every recording the Overview is about, as one page. Absent, it is about `bundle` alone. */
  inspectorSides?: readonly OverviewSide[] | undefined;
  /** Recordings already on the stage, left out of "Compare with…". */
  comparing?: readonly string[];
  /** Every recording of the comparison, hidden ones included; the stage is full at nine whatever is shown. */
  stageSize?: number;
  /** "Compare with…" picked a recording; by default this replay's URL gains it and shows both in a grid. */
  onCompareWith?: (id: string) => void;
  /** On a suite page, the suite's profile: it can name the view (views/resolve.ts). */
  suiteProfile?: string | undefined;
  /** Comparing: the per-recording chips the Compare view's headline shows. */
  compareSummary?: ReactNode;
  /** One line above the player: what this run measured (a grouped suite run). */
  headline?: ReactNode;
  /** A suite run: whether this run should start playing as soon as it is ready (a switch carries "was playing"). */
  playIntent?: PlayIntent | undefined;
}) {
  const errors = useMemo(() => collectErrors(bundle), [bundle]);
  const profile = useMemo(() => replayProfile(bundle), [bundle]);
  // why: a comparison owns the whole stage; its tiles are tab replays only.
  const videos = stage ? undefined : videoTracksLayout(bundle);
  // why: the page's view (`?view=`, the suite's or replay's profile, the number of recordings) sets how it opens and lays out.
  const comparisonContext = Boolean(stage && (comparing?.length ?? 0) > 1);
  const page = usePageView({ replay: bundle, suiteProfile, recordings: comparing?.length ?? 1, comparison: comparisonContext });
  const viewerDefaults = viewDefaults(page);
  // why: a layout an agent or a person stored on the server opens the Overview tab even when the bundle carries none.
  const overviewDoc = useOverviewDoc(previewsDefaultOverview() ? undefined : bundle.meta.id);
  const storedOverview = comparisonContext ? undefined : overviewDoc.spec;
  const overview = suite?.overviews?.[bundle.meta.id] ?? storedOverview ?? bundle.overview;
  const runSummary = suite?.summaries?.[bundle.meta.id];
  const overviewSides = inspectorSides?.map((side) => ({
    ...side,
    overview: side.focused ? overview : (suite?.overviews?.[side.id] ?? side.bundle.overview),
    summary: suite?.summaries?.[side.id],
  }));
  const hasOverview = hasOverviewContent([overview, runSummary, suite?.suiteSummary], overviewSides);
  const runFocus = suite?.comparedFocus ?? suite?.runFocus;
  const focus = useMemo(() => (runFocus?.length ? focusTests(runFocus) : undefined), [runFocus]);
  const performanceFocused = isPerformanceFocused({
    view: page.view.id,
    profiles: [profile, suiteProfile ? pageProfiles().find((candidate) => candidate.id === suiteProfile) : undefined],
    tags: bundle.meta.tags,
    captured: bundle.meta.captured,
  });
  // why: a performance-focused replay opens on Performance unless the person named a view (`?view=`) or has a stored tab (useViewState).
  // why: an authored story opens first, ahead of the view's own tab; a performance-focused run keeps its tab.
  const defaults =
    performanceFocused && page.source !== 'url'
      ? { ...viewerDefaults, tab: 'performance' }
      : hasOverview
        ? { ...viewerDefaults, tab: 'overview' }
        : viewerDefaults;
  const frames = useMemo(() => frameBands(sourceBundle.performance?.frames, timeline), [sourceBundle, timeline]);
  const opened = useMemo(() => {
    if (sharedPlayer) return { controller: sharedPlayer, step: undefined, resume: false, tab: undefined };
    const controller = new ReplayController(bundle, playerOptions(bundle, effects));
    // Permalinks open paused at their moment.
    const target = parsePermalink(location.search, location.hash, bundle.steps.length);
    // Back from edit mode (Done): resume at the editor's playhead, on this (edited) timeline, and play.
    const handoff = peekHandoff(bundle.meta.id);
    const at = handoff ? handoff.time : target.step === undefined ? target.time : bundle.steps[target.step]?.at;
    if (at !== undefined) controller.seek(at);
    // `openAt: 'first-error'` (a bug reproduction): just before the first error, on the tab that holds it. Permalinks win.
    const firstError = defaults.openAt === 'first-error' && at === undefined ? errors[0] : undefined;
    if (firstError) controller.seek(Math.max(0, firstError.at - defaults.leadMs));
    controller.setSpeed(appPlaybackSpeed(defaults.speed ?? 1));
    const step = target.step === undefined ? undefined : { index: target.step, time: controller.getTime() };
    return { controller, step, resume: Boolean(handoff), tab: firstError?.kind };
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- effects only change with the bundle (EditedViewer remounts)
  }, [bundle, sharedPlayer]);
  const player: Playback = opened.controller;
  useRunPlayIntent(playIntent, bundle.meta.id, player);
  // Resuming from the editor: play as soon as the replay is mounted (it mounts after the page transition).
  useEffect(() => {
    if (!opened.resume) return;
    clearHandoff(bundle.meta.id);
    let frame = 0;
    const started = performance.now();
    const tryPlay = () => {
      if (player.wrapper) player.play();
      else if (performance.now() - started < 5000) frame = requestAnimationFrame(tryPlay);
    };
    frame = requestAnimationFrame(tryPlay);
    return () => cancelAnimationFrame(frame);
  }, [bundle.meta.id, opened, player]);
  /** The step `[`/`]` last landed on, while the playhead has not moved since (see nextStepIndex). */
  const stepCursor = useRef(opened.step);
  useEffect(() => {
    stepCursor.current = opened.step;
  }, [opened]);
  const playerRegion = useRef<HTMLElement>(null);
  const switchFullscreen = usePlayerFullscreen(playerRegion, player);
  const shell = useRef<HTMLElement>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const shortcutsOpenRef = useRef(false);
  useEffect(() => {
    shortcutsOpenRef.current = shortcutsOpen;
  }, [shortcutsOpen]);
  const layout = useViewState(page.view.id, defaults, {
    errorTab: hasOverview ? undefined : opened.tab,
    fallbackTab: initialTab ?? (hasOverview ? 'overview' : 'console'),
  });
  const inspectorHeight = layout.height;
  const setInspectorHeight = layout.setHeight;
  const [speedHud, setSpeedHud] = useState<{ speed: number; id: number }>();
  const [stepsWidth, setStepsWidth] = useState(savedStepsWidth);
  const { railCollapsed, setRailCollapsed, tab, captions, switchCaptions } = layout;
  const workspace = useRef<HTMLDivElement>(null);
  usePluginEvents(bundle.meta.id, tab, player);
  // why: saved editor captions are the author's and show by default; the caption toggle hides them for this visit only.
  const [editedCaptionsHidden, setEditedCaptionsHidden] = useState(false);
  // Viewer-only presentation, independent of caption visibility and saved editor captions.
  const [captionNumbers, setCaptionNumbersState] = useState(() => readStorage(CAPTION_NUMBERS_KEY) === '1');
  const setCaptionNumbers = useCallback((next: boolean) => {
    writeStorage(CAPTION_NUMBERS_KEY, next ? '1' : '0');
    setCaptionNumbersState(next);
  }, []);
  // why: stacked layouts keep Steps in the inspector, so even a hidden inspector must keep its tab row.
  const mobile = useMediaQuery(MOBILE_QUERY);
  const stacked = useMediaQuery(STACKED_QUERY);
  const hidden = layout.hidden && !stacked;
  const viewport = useSyncExternalStore(player.subscribeViewport, player.getViewport, player.getViewport);
  const canFold = canFoldPanel(mobile, Boolean(stage), viewport.width / viewport.height);
  const collapsed = canFold && (layout.collapsed || (layout.hidden && stacked));
  /** `persist: false` is a transient change for one action (a shortcut that needs the panel), not a preference. */
  const { setCollapsed: storeCollapsed, setTab: storeTab } = layout;
  const panelMotion = usePanelMotion();
  const setCollapsed = useCallback(
    (next: boolean, persist = true) => {
      if (next && !canFold) return;
      const element = shell.current;
      if (element) panelMotion(element, 'rows');
      storeCollapsed(next, persist);
    },
    [canFold, panelMotion, storeCollapsed],
  );
  const collapsedRef = useRef(collapsed);
  useEffect(() => {
    collapsedRef.current = collapsed;
  }, [collapsed]);
  // why: stacked layouts share one panel, with Steps selected until a diagnostics tab is chosen.
  const [stepsSelected, setStepsSelected] = useState(!hasOverview);
  const [expandedRequest, setExpandedRequest] = useState<string>();
  const setTab = useCallback(
    (next: InspectorTab, persist = true) => {
      // invariant: a request is open only by an explicit choice (click, Enter, deep link); leaving Network forgets it so
      // coming back shows the list, never a row picked earlier.
      if (next !== 'network') setExpandedRequest(undefined);
      storeTab(next, persist);
      setStepsSelected(false);
      onTabChange?.(next);
    },
    [onTabChange, storeTab],
  );
  const mobilePanel = useMemo<MobilePanel | undefined>(
    () =>
      stacked
        ? {
            stepsSelected,
            onSelectSteps: () => setStepsSelected(true),
          }
        : undefined,
    [stacked, stepsSelected],
  );
  // invariant: request ids are positional per recording, so an open request never carries over when compare focus
  // moves this viewer to another recording (state adjusted during render, no stale frame).
  const [expandedFor, setExpandedFor] = useState(bundle.meta.id);
  if (expandedFor !== bundle.meta.id) {
    setExpandedFor(bundle.meta.id);
    setExpandedRequest(undefined);
  }
  // An expanded request needs room: a short desktop panel grows to 45% of the window while it is open (not
  // persisted) and goes back to the person's height when it closes or the tab changes, unless they resized it
  // meanwhile. Never shrinks a taller panel. Phones skip it (their panel already takes the rest of the screen).
  const grown = useRef<{ from: number; to: number } | undefined>(undefined);
  const inspectorHeightRef = useRef(inspectorHeight);
  useEffect(() => {
    inspectorHeightRef.current = inspectorHeight;
  }, [inspectorHeight]);
  const roomForRequest = expandedRequest !== undefined && tab === 'network' && !stacked && !collapsed;
  useEffect(() => {
    const element = shell.current;
    const animate = () => {
      if (element) panelMotion(element, 'rows');
    };
    if (roomForRequest) {
      // The player keeps at least MIN_PLAYER_SHARE of the viewer: the panel takes what is left above that.
      const shellHeight = element?.clientHeight ?? window.innerHeight;
      const chrome =
        (element?.querySelector<HTMLElement>('.app-topbar')?.offsetHeight ?? 0) +
        (element?.querySelector<HTMLElement>('.transport')?.offsetHeight ?? 0);
      const room = Math.round(shellHeight - chrome - shellHeight * MIN_PLAYER_SHARE);
      const target = clampInspectorHeight(Math.min(Math.round(window.innerHeight * REQUEST_PANEL_SHARE), room));
      if (grown.current || inspectorHeightRef.current >= target) return;
      grown.current = { from: inspectorHeightRef.current, to: target };
      animate();
      setInspectorHeight(target);
    } else if (grown.current) {
      const { from, to } = grown.current;
      grown.current = undefined;
      if (inspectorHeightRef.current !== to) return;
      animate();
      setInspectorHeight(from);
    }
  }, [panelMotion, roomForRequest, setInspectorHeight]);

  // why: a tab that declares the height it needs (Performance: headline, timeline, rows) grows a short panel to fit; a drag or saved height ends it.
  const growDock = useCallback(
    (to: number) => {
      if (shell.current) panelMotion(shell.current, 'rows');
      setInspectorHeight(to);
    },
    [panelMotion, setInspectorHeight],
  );
  const [hadSavedHeight] = useState(() => readStorage(viewSettingKey(page.view.id, 'dock-height')) !== null);
  const markDockSized = useDockGrow({
    shell,
    height: inspectorHeight,
    active: !collapsed && !stacked && !hidden,
    savedHeight: hadSavedHeight,
    grow: growDock,
  });

  const notify = useCallback((message: string) => showToast(message), []);
  // Built-in features (plugins/features.tsx, e.g. comments): opening their tab unfolds the panel when it is folded, and a
  // feature's key (`M`) reaches it through the action it registered.
  const startComment = useRef<() => void>(undefined);
  const registerStartAction = useCallback((start: (() => void) | undefined) => {
    startComment.current = start;
  }, []);
  const openFeaturePanel = useCallback(
    (target: string) => {
      if (collapsedRef.current) setCollapsed(false, false);
      setTab(target as InspectorTab);
    },
    [setCollapsed, setTab],
  );

  const renamed = useStepRenaming();
  const steps = labelledSteps(bundle.steps, renamed);
  const actions = useMemo<ViewerActions>(() => {
    // Shortcuts and jumps that land in the panel unfold it first, transiently. Playback, seeks and steps never do.
    const showPanel = () => {
      if (collapsedRef.current) setCollapsed(false, false);
    };
    const jumpToError = (error: ReplayError) => {
      showPanel();
      player.seek(error.at);
      setTab(error.kind, false);
      if (error.requestId) {
        const id = error.requestId;
        setExpandedRequest(id);
        requestAnimationFrame(() => document.querySelector(`[data-request-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' }));
      }
    };
    const goToStep = (index: number) => {
      const step = bundle.steps[index];
      if (!step) return;
      player.seek(step.at);
      stepCursor.current = { index, time: player.getTime() };
      setPageUrl(stepPermalink(location.href, index));
    };
    const currentStep = () => (stepCursor.current?.time === player.getTime() ? stepCursor.current.index : undefined);
    return {
      steps,
      errors,
      setTab,
      setExpandedRequest,
      goToStep,
      goToNextStep: () => {
        const index = nextStepIndex(bundle.steps, player.getTime(), currentStep());
        if (index >= 0) goToStep(index);
      },
      goToPreviousStep: () => {
        const index = previousStepIndex(bundle.steps, player.getTime(), currentStep());
        if (index >= 0) goToStep(index);
      },
      jumpToError,
      goToNextError: () => {
        const error = nextError(errors, player.getTime());
        if (error) jumpToError(error);
        else notify(errors.length ? 'No later errors' : 'No errors in this replay');
      },
      goToPreviousError: () => {
        const error = previousError(errors, player.getTime());
        if (error) jumpToError(error);
        else notify(errors.length ? 'No earlier errors' : 'No errors in this replay');
      },
      copyLink: () => {
        const url = timePermalink(location.href, player.getTime());
        setPageUrl(url);
        void copyText(url).then((copied) => notify(copied ? `Link to ${formatClock(player.getTime())} copied` : 'Could not copy the link'));
      },
      switchFullscreen,
      captions: effects?.captions.length ? !editedCaptionsHidden : captions,
      switchCaptions: effects?.captions.length ? () => setEditedCaptionsHidden((was) => !was) : switchCaptions,
      captionNumbers,
      setCaptionNumbers,
      openShortcuts: () => {
        setShortcutsOpen(true);
      },
      notify,
      editsVersion: edited ? editsVersion(editListOf(edited.stored)) : '',
      editCaptions: Boolean(effects?.captions.length),
      // why: a comparison's shared clock is not this replay's own, so its music would not line up.
      ...(music && !sharedPlayer ? { music } : {}),
      highlights: projectHighlights(highlights, timeline ?? editTimeline(undefined, player.duration)),
      tracks: defaults.tracks,
      tabOrder: defaults.tabs,
      performanceFocused,
      frames,
      ...(focus ? { focus, focusSpots: focusSpots(bundle, focus) } : {}),
      // invariant: only an unedited, unshared clock matches the recording's own times, which the hover preview reads.
      ...(timeline || sharedPlayer ? {} : { source: bundle }),
    };
  }, [
    sharedPlayer,
    focus,
    bundle,
    performanceFocused,
    frames,
    defaults.tabs,
    defaults.tracks,
    steps,
    captionNumbers,
    captions,
    editedCaptionsHidden,
    edited,
    effects,
    music,
    highlights,
    timeline,
    errors,
    notify,
    player,
    setCaptionNumbers,
    setCollapsed,
    setTab,
    switchCaptions,
    switchFullscreen,
  ]);

  // Client plugins (src/client/plugins/): one context per plugin for this replay; their actions and panel entries are
  // More-menu items (bar actions are header buttons on desktop), their settings close the menu, open panels draw in a drawer.
  const pluginContexts = usePluginContexts(bundle, player);
  usePluginShortcuts(pluginContexts);
  const pluginMenu = usePluginMenu(pluginContexts, mobile);
  // Memoised so the (memo) header does not re-render on inspector tab switches.
  // why: the recording picker stays in More (Compare with… in the View submenu) so the top bar keeps room for the view and layout switches. A suite already
  // says which runs belong together, so it offers no way to add another recording.
  const inSuite = Boolean(suite);
  const hasKeyboard = useHasKeyboard();
  const deletion = useReplayDeletion(bundle.meta.id, bundle.meta.title, true);
  const headerMenuItems = useMemo<TopbarMenuItem[]>(
    () => [
      ...(inSuite || !sharedPlayer
        ? []
        : [
            {
              label: 'Add a recording',
              icon: <AnimatedIcon name="plus" />,
              onSelect: () => setPickerOpen(true),
              testId: 'compare-with',
            },
          ]),
      ...pluginMenu.items,
      ...(betaMalleable()
        ? [{ label: 'Plugin workshop', icon: <AnimatedIcon name="puzzle" />, onSelect: openWorkshop, testId: 'malleable-open' }]
        : []),
      // why: only where a keyboard can press them (useHasKeyboard): never on a touch screen without one.
      ...(!hasKeyboard
        ? []
        : [
            {
              label: 'Keyboard shortcuts',
              icon: <AnimatedIcon name="keyboard" />,
              onSelect: actions.openShortcuts,
              shortcut: shortcutLabel('shortcuts'),
              ariaKeyshortcuts: 'Shift+?',
              section: 'after-settings' as const,
            },
          ]),
      {
        label: 'Delete replay',
        icon: <AnimatedIcon name="trash-2" />,
        onSelect: deletion.requestDelete,
        testId: 'delete-replay',
        variant: 'destructive',
        section: 'after-settings',
      },
    ],
    [actions.openShortcuts, deletion.requestDelete, hasKeyboard, inSuite, pluginMenu.items, sharedPlayer],
  );
  // The run's own first source wins; a run opened in a suite without one shows the suite's subject, so every run
  // of a review carries the same chip.
  const source = useMemo(() => topbarSource(bundle.context?.sources, suite?.subject), [bundle.context?.sources, suite?.subject]);
  const inspectorCollapse = { collapsed, canFold, onCollapsedChange: setCollapsed };
  const headerStatus = useMemo(() => {
    const chip = outcome(bundle, status);
    return chip || source || edited ? (
      <>
        {chip}
        {edited ? <EditedChip id={bundle.meta.id} edited={edited} fresh={opened.resume} /> : null}
        {source ? <SourceChip source={source} /> : null}
      </>
    ) : undefined;
  }, [bundle, edited, opened.resume, source, status]);

  // Phones: toasts rise from just above the transport (over the player's bottom edge), so they never cover the
  // playback controls or the panel's tabs, whether the panel is open, folded or folding.
  useEffect(() => {
    const element = shell.current;
    const transport = element?.querySelector<HTMLElement>('.transport');
    const workspaceElement = workspace.current;
    if (!mobile || !element || !transport || !workspaceElement) return;
    const root = document.documentElement.style;
    const place = () => {
      const offset = `${Math.max(16, Math.round(window.innerHeight - transport.getBoundingClientRect().top + 8))}px`;
      root.setProperty('--toast-offset-mobile', offset);
      root.setProperty('--toast-offset', offset);
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(workspaceElement);
    observer.observe(element);
    return () => {
      observer.disconnect();
      root.removeProperty('--toast-offset-mobile');
      root.removeProperty('--toast-offset');
    };
  }, [mobile]);

  // Editing `#step-n` in the address bar of an open replay is a same-document navigation: follow it.
  useEffect(() => {
    const onHashChange = () => {
      const target = parsePermalink('', location.hash, bundle.steps.length);
      if (target.step !== undefined) actions.goToStep(target.step);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [actions, bundle.steps.length]);

  const views = switcherViews(pageViews());
  const viewChoice: ViewChoice = { views, current: page.view.id, onSelect: page.select, onReset: layout.reset };
  useWindowKeydown((event) => {
    if (event.defaultPrevented || shortcutsOpen || comparisonContext) return;
    const action = shortcutFor(event, event.target instanceof HTMLElement ? event.target : null);
    if (action !== 'next-view' && action !== 'previous-view') return;
    event.preventDefault();
    const next = cycleView(views, page.view.id, action === 'next-view' ? 1 : -1);
    if (next) page.select(next.id);
  });
  const quietPlaying = useQuietPlaying(player, defaults.chrome === 'quiet');
  const showRail = bundle.steps.length > 0 && defaults.steps !== 'hidden';

  usePaletteSections('viewer', () =>
    viewerPaletteSections({
      bundle,
      errors,
      actions,
      openRequest: (id, at) => {
        player.seek(at);
        if (collapsedRef.current) setCollapsed(false, false);
        actions.setTab('network');
        actions.setExpandedRequest(id);
      },
      openConsole: (at) => {
        player.seek(at);
        if (collapsedRef.current) setCollapsed(false, false);
        actions.setTab('console');
      },
      download: document.querySelector<HTMLElement>('[data-testid="download-video"]')
        ? () => document.querySelector<HTMLElement>('[data-testid="download-video"]')?.click()
        : undefined,
    }),
  );
  // why: a suite already says which runs belong together, so its palette offers the suite's runs instead.
  usePaletteSections('compare', () =>
    inSuite
      ? []
      : [
          compareSection({
            base: bundle.meta,
            replays: cachedReplays(),
            exclude: comparing ?? [bundle.meta.id],
            pick: (id) => (onCompareWith ? onCompareWith(id) : compareWith(bundle.meta.id, id, compareLayoutFor(bundle, suiteProfile))),
            choose: () => setPickerOpen(true),
          }),
        ],
  );
  useViewerKeys({
    player,
    actions,
    paused: shortcutsOpenRef,
    collapsed: collapsedRef,
    hidden,
    setCollapsed,
    onSpeedKey: (speed) => {
      // why: keyboard speed changes flash a HUD on the player; the menu shows its own choice.
      player.setSpeed(speed);
      setSpeedHud({ speed, id: performance.now() });
    },
    startComment,
    toggleSteps: showRail && !stacked ? () => setRailCollapsed(!railCollapsed) : undefined,
    inRunSet: Boolean(suite || sharedPlayer),
  });

  const viewer = (
    <ViewerContext.Provider value={actions}>
      <main
        ref={shell}
        className="app-shell"
        data-mobile={mobile || undefined}
        data-tab={stacked && stepsSelected ? 'steps' : tab}
        data-inspector-collapsed={collapsed || undefined}
        data-inspector-hidden={hidden || undefined}
        data-profile={profile?.id}
        data-view={page.view.id}
        data-chrome={defaults.chrome === 'quiet' ? 'quiet' : undefined}
        data-playing={quietPlaying || undefined}
        style={{ '--inspector-height': inspectorRow(hidden, collapsed && !mobile, inspectorHeight) } as CSSProperties}
      >
        {deletion.dialog}
        {skipLink ? (
          <a className="skip-link" href="#replay-player">
            Skip to replay
          </a>
        ) : null}
        <ViewerHeader
          bundle={bundle}
          compact={mobile}
          menuItems={headerMenuItems}
          pluginActions={pluginMenu.bar}
          menuFooter={pluginMenu.settings}
          menu={menu}
          menuSettings={
            comparisonContext ? null : (
              <ViewMenuItems
                {...viewChoice}
                showReset={false}
                {...(inSuite || sharedPlayer ? {} : { onCompare: () => setPickerOpen(true) })}
              />
            )
          }
          menuTail={<ResetViewItem onReset={layout.reset} />}
          {...(titleMenu ? { titleMenu } : {})}
          {...(titleFrom ? { titleFrom } : {})}
          {...(backHref ? { backHref } : {})}
          {...(title ? { title } : {})}
          {...(prefix ? { prefix } : {})}
          {...(headerStatus ? { status: headerStatus } : {})}
          {...(suite ? { suite } : {})}
          leadingActions={headerActions}
          hasEdits={Boolean(edited)}
        />
        <div
          ref={workspace}
          className={`workspace ${showRail ? '' : 'no-steps'}`}
          data-rail-collapsed={(railCollapsed && bundle.steps.length > 0) || undefined}
          style={stepsWidth ? ({ '--steps-width': `${stepsWidth}px` } as CSSProperties) : undefined}
        >
          <section ref={playerRegion} className="player-region" aria-label="Replay">
            {headline}
            {defaults.headline.length ? (
              <Suspense fallback={null}>
                <ViewHeadline
                  ids={defaults.headline}
                  view={page.view.id}
                  bundle={bundle}
                  openTab={openFeaturePanel}
                  onComment={() => startComment.current?.()}
                  compareSummary={compareSummary}
                />
              </Suspense>
            ) : null}
            <VideoStage replayId={bundle.meta.id} videos={videos}>
              <div className="stage-wrap" data-video-only={videos?.layout === 'only' || undefined}>
                {stage ?? <PlayerStage />}
                {videos?.layout === 'only' ? <VideoTracks replayId={bundle.meta.id} videos={videos} /> : null}
                {/* why: a comparison's stage draws the step caption on its focused tile's frame (CompareTile.tsx). */}
                {effects?.captions.length && !editedCaptionsHidden ? <EditCaption captions={effects.captions} /> : null}
                {!effects?.captions.length && captions && bundle.steps.length > 0 && !stage ? <StepCaption /> : null}
                <SkipIndicator />
                {speedHud ? <SpeedHud key={speedHud.id} speed={speedHud.speed} /> : null}
                <FullscreenButton region={playerRegion} />
              </div>
            </VideoStage>
            <Transport />
          </section>
          {showRail && !stacked ? (
            <>
              <RailSplit
                workspace={workspace}
                width={stepsWidth}
                onWidthChange={setStepsWidth}
                collapsed={railCollapsed}
                onCollapsedChange={setRailCollapsed}
              />
              <StepRail />
              {railCollapsed ? <RailEdgeTab onOpen={() => setRailCollapsed(false)} /> : null}
            </>
          ) : null}
        </div>
        {stacked || hidden ? null : (
          <InspectorSplit
            shell={shell}
            storageKey={viewSettingKey(page.view.id, 'dock-height')}
            height={inspectorHeight}
            onHeightChange={(next) => {
              markDockSized();
              setInspectorHeight(next);
            }}
            collapsed={collapsed}
            onCollapsedChange={setCollapsed}
          />
        )}
        {hidden ? (
          <ShowDetails onShow={() => setCollapsed(false, false)} />
        ) : (
          <Inspector
            bundle={bundle}
            sourceBundle={sourceBundle}
            timeline={timeline}
            tab={tab}
            expandedRequest={expandedRequest}
            collapse={inspectorCollapse}
            runSummary={runSummary}
            suiteSummary={suite?.suiteSummary}
            overview={overview}
            overviewDoc={overviewDoc}
            {...(mobilePanel ? { mobile: mobilePanel } : {})}
            compare={
              inspectorScope || inspectorPeers
                ? {
                    scope: inspectorScope,
                    peers: inspectorPeers,
                    columns: inspectorColumns,
                    sides: overviewSides,
                  }
                : undefined
            }
          />
        )}
        <StepAnnouncer />
        {pluginMenu.drawer}
        {betaMalleable() ? (
          <Suspense fallback={null}>
            <MalleableHost bundle={bundle} player={player} />
          </Suspense>
        ) : null}
        <ShortcutSheet open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
        {pickerOpen ? (
          <Suspense fallback={null}>
            <ComparePicker
              base={bundle.meta}
              exclude={comparing ?? [bundle.meta.id]}
              {...(stageSize === undefined ? {} : { stageSize })}
              open
              onOpenChange={setPickerOpen}
              onPick={(id) => {
                setPickerOpen(false);
                if (onCompareWith) onCompareWith(id);
                else compareWith(bundle.meta.id, id, compareLayoutFor(bundle, suiteProfile));
              }}
            />
          </Suspense>
        ) : null}
      </main>
    </ViewerContext.Provider>
  );
  return (
    <PlayerContext.Provider value={player}>
      <PluginContexts.Provider value={pluginContexts}>
        <FeatureProviders
          replayId={bundle.meta.id}
          timeline={timeline}
          openPanel={openFeaturePanel}
          registerStartAction={registerStartAction}
        >
          {viewer}
        </FeatureProviders>
      </PluginContexts.Provider>
    </PlayerContext.Provider>
  );
}

/** Steps passed within this long of each other (a scrub, a held `J`) are announced once, where they settle. */
const STEP_ANNOUNCE_SETTLE_MS = 300;

/**
 * Announces the active step to screen readers politely when it changes (not on first render). The playhead
 * itself is never announced, and a burst of step changes is announced once, after it settles.
 */
function StepAnnouncer() {
  const player = usePlayer();
  const { steps } = useViewer();
  const region = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let last = activeStepIndex(steps, player.getTime(), player.duration);
    let timer = 0;
    const unsubscribe = player.subscribeTime(() => {
      const active = activeStepIndex(steps, player.getTime(), player.duration);
      if (active === last) return;
      last = active;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const step = steps[last];
        if (step && region.current) region.current.textContent = `Step ${last + 1} of ${steps.length}: ${step.label}`;
      }, STEP_ANNOUNCE_SETTLE_MS);
    });
    return () => {
      unsubscribe();
      window.clearTimeout(timer);
    };
  }, [player, steps]);
  return <div ref={region} className="visually-hidden" aria-live="polite" data-testid="step-announcer" />;
}

type HeaderTitleInput = {
  bundle: ReplayBundle;
  title: string | undefined;
  prefix: string | undefined;
  status: ReactNode;
  backHref: string | undefined;
  titleMenu: ReactNode;
  titleFrom: string | undefined;
};

/**
 * why: the chip is for explicit outcomes only (the suite's run status, or Failed for a standalone run that logged an
 * error or a failed request, the same rule the home feed uses). Raw error counts live in the Console and Network rows.
 */
function outcome(bundle: ReplayBundle, status: ReactNode): ReactNode {
  if (status) return status;
  const failed = bundle.console.some((entry) => entry.level === 'error') || bundle.network.some(isFailedRequest);
  return failed ? (
    <StatusLabel tone="danger" strong data-testid="run-status">
      Failed
    </StatusLabel>
  ) : undefined;
}

function headerTitle({ bundle, title, prefix, status, backHref, titleMenu, titleFrom }: HeaderTitleInput) {
  const chip = outcome(bundle, status);
  return {
    title: title ?? bundle.meta.title,
    ...(prefix ? { prefix } : {}),
    ...(chip ? { status: chip } : {}),
    ...(backHref ? { backHref } : {}),
    ...(titleMenu ? { titleMenu } : {}),
    ...(titleFrom ? { titleFrom } : {}),
    titleId: 'replay-title',
  };
}

const ViewerHeader = memo(function ViewerHeader({
  bundle,
  title,
  prefix,
  status,
  suite,
  compact,
  menu,
  menuItems,
  menuFooter,
  menuSettings,
  menuTail,
  pluginActions,
  backHref,
  titleMenu,
  titleFrom,
  leadingActions,
  hasEdits = false,
}: {
  bundle: ReplayBundle;
  /** Before the built-in icon actions (a comparison's layout switch). */
  leadingActions?: ReactNode;
  /** The replay has saved edits: a dot on the Edit button (the title shows "Edited …" as quiet text). */
  hasEdits?: boolean;
  /** Client plugins' settings, at the bottom of the More menu. */
  menuFooter: ReactNode;
  /** Client plugins' bar actions (desktop): icon buttons after the built-in ones. */
  pluginActions: ReactNode;
  titleMenu?: ReactNode;
  titleFrom?: string;
  title?: string;
  prefix?: string;
  status?: ReactNode;
  suite?: SuiteDetails;
  compact: boolean;
  menu?: ReactNode;
  menuSettings?: ReactNode;
  menuTail?: ReactNode;
  menuItems: TopbarMenuItem[];
  backHref?: string;
}) {
  const shared = headerTitle({ bundle, title, prefix, status, backHref, titleMenu, titleFrom });
  if (compact)
    return (
      <PhoneHeader
        bundle={bundle}
        suite={suite}
        menu={menu}
        menuItems={menuItems}
        menuFooter={menuFooter}
        menuSettings={menuSettings}
        menuTail={menuTail}
        hasEdits={hasEdits}
        leadingActions={leadingActions}
        {...shared}
      />
    );
  return (
    <DesktopHeader
      {...shared}
      bundle={bundle}
      suite={suite}
      menu={menu}
      menuItems={menuItems}
      menuFooter={menuFooter}
      menuSettings={menuSettings}
      menuTail={menuTail}
      leadingActions={leadingActions}
      pluginActions={pluginActions}
      hasEdits={hasEdits}
    />
  );
});

/**
 * Phones: the bar keeps the title, Edit and More, so the title keeps its room at 320 px. Details, the copy-link choices,
 * Compare and the downloads live in More; details open as a bottom sheet headed by the full title, which the bar cuts.
 */
function PhoneHeader({
  bundle,
  suite,
  menuItems,
  hasEdits = false,
  leadingActions,
  ...props
}: {
  bundle: ReplayBundle;
  hasEdits?: boolean;
  leadingActions: ReactNode;
  suite: SuiteDetails | undefined;
  /** Recording actions, with comparison first and keyboard utilities after settings. */
  menuItems: TopbarMenuItem[];
  menu: ReactNode;
  menuFooter: ReactNode;
  menuSettings?: ReactNode;
  menuTail?: ReactNode;
  title: string;
  titleId: string;
  prefix?: string;
  status?: ReactNode;
  backHref?: string;
  titleMenu?: ReactNode;
  titleFrom?: string;
}) {
  const download = useDownloadMenu(bundle.meta, { exportable: !isVideoReplay(bundle) });
  const player = usePlayer();
  const { steps } = useViewer();
  const [details, setDetails] = useState(false);
  const detailsItem: TopbarMenuItem = {
    label: 'Replay details',
    icon: <AnimatedIcon name="info" />,
    onSelect: () => setDetails(true),
    testId: 'replay-details',
  };
  return (
    <>
      <Topbar
        {...props}
        compact
        appearanceInMenu
        menuItems={[detailsItem, ...copyLinkItems(player, steps, suite?.href), ...menuItems, ...download.items]}
        actions={
          <>
            <ActionsBar
              actions={{
                'core:compare': leadingActions,
                // why: a video plays straight through, so cuts and speed changes cannot move its picture; editing waits for that.
                'core:edit': editingEnabled() && !isVideoReplay(bundle) ? <EditButton id={bundle.meta.id} hasEdits={hasEdits} /> : null,
              }}
            />
            {download.progress}
          </>
        }
      />
      <ReplayInfoButton bundle={bundle} suite={suite} sheet title={props.title} open={details} onOpenChange={setDetails} />
    </>
  );
}

/** The layout two recordings open in: the one of the view the page will be in once it compares. */
function compareLayoutFor(bundle: ReplayBundle, suiteProfile: string | undefined) {
  return viewDefaults(resolvePageView({ search: location.search, replay: bundle, suiteProfile, recordings: 2 })).layout;
}

/** The dock's grid row: none while the view hides it, the tab row while folded, else its height. */
function inspectorRow(hidden: boolean, folded: boolean, height: number) {
  if (hidden) return '0px';
  return folded ? 'var(--inspector-folded-height)' : `${height}px`;
}

/** A view that hides the inspector (Walkthrough) leaves this at the bottom edge; it opens the panel for this visit. */
function ShowDetails({ onShow }: { onShow: () => void }) {
  return (
    <button type="button" className="show-details" onClick={onShow} data-testid="show-details">
      Show details
    </button>
  );
}

/** Edit uses the same quiet icon button as the viewer's other toolbar actions; a dot on it says the replay has edits. */
/** What the viewer knows about a replay's saved edits. */
export interface EditedState {
  stored: StoredReplayEdits;
  /** The original (unedited) replay is on screen. */
  original: boolean;
  setOriginal: (original: boolean) => void;
}

/**
 * The edit state as quiet text beside the title ("Edited 2h ago", no border — the run status is the row's one strong
 * mark), and its menu: who saved the edits and when, a switch to the original recording (and back), and edit mode.
 * Reads "Original recording" while the original is shown.
 */
function EditedChip({ id, edited, fresh = false }: { id: string; edited: EditedState; fresh?: boolean }) {
  const { stored, original, setOriginal } = edited;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            className="edited-chip"
            data-fresh={fresh || undefined}
            data-testid="edited-chip"
            aria-label={original ? 'Showing the original recording' : 'Edited replay'}
          />
        }
      >
        <span className="edited-label">
          <span className="edited-text">
            {original ? 'Original recording' : stored.updatedAt ? `Edited ${savedAgo(stored.updatedAt)}` : 'Edited'}
          </span>
          <AnimatedIcon name="chevron-down" />
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="bottom" align="start" className="w-auto min-w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="font-normal text-[var(--text-tertiary)]">
            {stored.updatedBy ? `Edited by ${stored.updatedBy}` : 'Edited'}
            {stored.updatedAt ? ` · ${savedAgo(stored.updatedAt)}` : ''}
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuItem onClick={() => setOriginal(!original)} data-testid="switch-original">
          {original ? 'View edited' : 'View original'}
        </DropdownMenuItem>
        {editingEnabled() ? (
          <DropdownMenuItem render={<a href={editHref(id)} className="menu-link" />} data-testid="open-editor">
            <AnimatedIcon name="pencil" />
            Open editor
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** `?original=1` shows the recording as captured; times in `?t=` and `#step-n` belong to one version, so a switch drops them. */
function readOriginal() {
  return new URLSearchParams(location.search).get('original') === '1';
}

/** The saved music as a Viewer prop, only while the edited version is the one on screen: the original plays as recorded. */
const musicProps = (music: ReplayMusic | undefined, edited: boolean) => (edited && music ? { music } : {});

/**
 * The viewer with the replay's saved edits applied (src/shared/edits.ts): trims and cuts played seamlessly, steps and
 * rows inside them gone, every time on the edited timeline. `edits` undefined (none, or they failed to load) shows the
 * replay as recorded. Remounts the player when the version on screen changes.
 */
export function EditedViewer({ edits, ...props }: Parameters<typeof Viewer>[0] & { edits: LoadedEdits | undefined }) {
  const { bundle } = props;
  const [original, setOriginalState] = useState(readOriginal);
  const stored = edits?.stored;
  // why: a rename only relabels steps, so it never remounts the player or rebuilds the bundle: playback goes on under it.
  const structural = stored ? withoutStepNames(editListOf(stored)) : undefined;
  const contentKey = editsVersion(structural);
  // why: a video plays straight through, so its edits (saved through the API) cannot change what is shown.
  const hasEdits = Boolean(structural && !isEmptyEdits(structural)) && !isVideoReplay(bundle);
  const shown = useMemo(
    () => (structural && hasEdits && !original ? applyEdits(bundle, structural) : undefined),
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- why: `contentKey` is the content of `structural`
    [bundle, hasEdits, original, contentKey],
  );
  const renaming = useStepRenamer({
    replayId: bundle.meta.id,
    steps: bundle.steps,
    stepIndices: shown?.stepIndices ?? bundle.steps.map((_, index) => index),
    people: bundle.meta.people,
    edits,
    original,
  });
  const setOriginal = useCallback((next: boolean) => {
    const url = new URL(location.href);
    url.searchParams.delete('t');
    url.hash = '';
    if (next) url.searchParams.set('original', '1');
    else url.searchParams.delete('original');
    setPageUrl(url);
    setOriginalState(next);
  }, []);
  const edited = useMemo(
    () => (stored && hasEdits ? { stored, original, setOriginal } : undefined),
    [hasEdits, original, setOriginal, stored],
  );
  return (
    <StepRenamingContext value={renaming}>
      <Viewer
        key={`${bundle.meta.id}:${original ? 'original' : contentKey}`}
        {...props}
        bundle={shown?.bundle ?? bundle}
        sourceBundle={bundle}
        {...(shown ? { effects: shown.effects, timeline: shown.timeline } : {})}
        {...musicProps(stored?.music, Boolean(shown))}
        {...(stored?.highlights ? { highlights: stored.highlights } : {})}
        {...(edited ? { edited } : {})}
      />
    </StepRenamingContext>
  );
}
