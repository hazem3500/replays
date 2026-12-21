import './editor/skeleton.css';
import { DockSkeleton } from './editor/DockSkeleton.tsx';
import { TopbarActionsSkeleton } from './editor/EditorSkeletonParts.tsx';
import { useBetaFlag } from './settings/labs.ts';
import { InspectorSkeleton } from './editor/InspectorSkeleton.tsx';
import { PhoneEditorSkeleton } from './editor/PhoneEditorSkeleton.tsx';

import { type CSSProperties, type ReactNode, useEffect, useState } from 'react';

import type { ReplayEdits } from '../shared/edits.ts';
import type { ReplayStep } from '../shared/replay.ts';
import { apiUrl } from './api/fetch.ts';
import { useLandedContent } from './hooks/use-landed-content.ts';
import { useLoadingProgressMotion } from './hooks/use-loading-progress-motion.ts';
import { useLoadProgress } from './load-progress.ts';
import { isWide, MOBILE_QUERY, useMediaQuery } from './media.ts';
import { canFoldPanel } from './lib/phone-sheet.ts';
import { readStorage } from './storage.ts';
import { COMPARE_VIEW, STANDARD_VIEW, viewSettingKey } from './views/settings.ts';
import { currentSearchParam } from './routing/navigate.ts';
import { LoadingPanel, LoadingRail, LoadingTabs, LoadingTopbar, LoadingTransport } from './ViewerLoadingParts.tsx';
import { replayHref } from './routing/links.ts';
import { SuiteSidebarSkeleton, TilesSkeleton } from './SuiteLoadingParts.tsx';
import { KeyboardIcon } from 'lucide-react';
import { Topbar, type TopbarMenuItem } from './Topbar.tsx';
import { EDITOR_DOCK } from './editor/dock-size.ts';

/** Loading retains the destination's geometry and known poster, without drawing pretend controls or data. */

/*
 * Repeated from the viewer chunk (StepRail.tsx, viewer/inspector-size.ts, Viewer.tsx) to keep it out of every page's
 * bundle; keep in sync. The default panel height is the shell's CSS default (styles.css), the viewer's
 * defaultInspectorHeight().
 */
const STEPS_WIDTH_KEY = 'replays-steps-width';
const MIN_INSPECTOR_HEIGHT = 120;

/**
 * What the page opening the replay already knows (the index writes it before navigating; see OPEN_HINT_KEY):
 * the title, the recording's viewport and step count.
 */
export const OPEN_HINT_KEY = 'replays-open-hint';
export interface OpenHint {
  id: string;
  title?: string;
  viewport?: { width: number; height: number };
  steps?: number;
  /** A source chip (a linked pull request or ticket) shows beside the title. */
  source?: boolean;
  /** The card's poster, or its opening still when loaded: the frame shows it while loading (transitions/open-hint.ts). */
  poster?: string;
  /** `poster` is the opening still (the replay's first paint), not the list poster. */
  still?: boolean;
  /** A suite card's run count, and how many of those runs have a recording (the tiles its Grid compares). */
  runs?: number;
  recordings?: number;
}

/** The opening still's format version (src/server/posters.ts); bumping it refetches every cached still. */
export const OPEN_STILL_VERSION = 2;

/** A replay's opening still by id: what the player paints first, for loads that no card's poster describes. */
function openStillUrl(id: string) {
  return apiUrl(`replays/${encodeURIComponent(id)}/open?v=${OPEN_STILL_VERSION}`);
}

function readHint(): OpenHint | undefined {
  try {
    const raw = sessionStorage.getItem(OPEN_HINT_KEY);
    if (!raw) return undefined;
    const hint = JSON.parse(raw) as OpenHint;
    return location.pathname.includes(`/${encodeURIComponent(hint.id)}`) ? hint : undefined;
  } catch {
    return undefined;
  }
}

/** why: skeletons only render in the browser today, but a server render must not throw on `window`. */
function viewportHeight() {
  return typeof window === 'undefined' ? 800 : window.innerHeight;
}

/** The Steps rail's width the viewer will open with: 0 folded, undefined for the default width. */
function railWidth(view: string, comparison: boolean) {
  const savedRail = readStorage(viewSettingKey(view, 'rail-collapsed'));
  // why: with nothing saved a single replay opens Steps on wide screens and a comparison keeps it folded (views.ts, hooks/use-view-state.ts); match it or the stage shifts.
  const railCollapsed = savedRail === '1' || (savedRail !== '0' && (comparison || !isWide()));
  if (railCollapsed) return 0;
  const savedWidth = Number(readStorage(STEPS_WIDTH_KEY));
  return Number.isFinite(savedWidth) && savedWidth > 0 ? savedWidth : undefined;
}

function layout(hint: OpenHint | undefined, comparing?: number) {
  // why: the replay's own profile is unknown until it loads, so the skeleton takes the view the URL names, else Compare when the page is known to compare (even one frame, `0`), else Standard.
  const view = currentSearchParam('view') ?? (comparing === undefined ? STANDARD_VIEW : COMPARE_VIEW);
  const savedHeight = Number(readStorage(viewSettingKey(view, 'dock-height')));
  const maxHeight = Math.max(MIN_INSPECTOR_HEIGHT, Math.round(viewportHeight() * 0.6));
  const height =
    Number.isFinite(savedHeight) && savedHeight > 0
      ? Math.round(Math.min(Math.max(savedHeight, MIN_INSPECTOR_HEIGHT), maxHeight))
      : undefined;
  const savedCollapsed = readStorage(viewSettingKey(view, 'dock-collapsed'));
  const collapsed = savedCollapsed === '1';
  const ratio = hint?.viewport && hint.viewport.height > 0 ? hint.viewport.width / hint.viewport.height : 16 / 10;
  // why: a suite with two or more recordings opens comparing them in its Grid, unless its address names one run.
  const tiles = /\/s\/[^/]+\/r\//.test(location.pathname) ? 0 : (hint?.recordings ?? 0);
  const stepsWidth = railWidth(view, comparing !== undefined || tiles > 0);
  const tab = readStorage(viewSettingKey(view, 'tab')) || DEFAULT_TAB;
  return { height, collapsed, stepsWidth, ratio, tiles, tab };
}

/** A skeleton that disappeared this recently hands over to the next one at once (no second fade-in). */
let lastVisibleAt = Number.NEGATIVE_INFINITY;
const SHOW_DELAY_MS = 150;
/** why: the dock opens on Console until a tab is chosen (viewer/Inspector.tsx). */
const DEFAULT_TAB = 'console';

function loadingStyle(shape: ReturnType<typeof layout>, mobile: boolean): CSSProperties {
  return {
    ...(shape.collapsed && !mobile
      ? { '--inspector-height': 'var(--inspector-folded-height, 37px)' }
      : shape.height === undefined
        ? {}
        : { '--inspector-height': `${shape.height}px` }),
    '--sk-ratio': String(shape.ratio),
  } as CSSProperties;
}

function loadingPanelCollapsed(shape: ReturnType<typeof layout>, mobile: boolean, compare: boolean) {
  return shape.collapsed && canFoldPanel(mobile, compare, shape.ratio);
}

export function ViewerSkeleton({
  label = 'Loading replay',
  suite = false,
  comparing,
}: {
  label?: string;
  /** The whole suite workspace: its runs sidebar too, and its Grid's tiles when the opened card counted them. */
  suite?: boolean;
  /** A comparison: its bar, and this many tiles when it opens in its Grid (0 for one frame). */
  comparing?: number | undefined;
}) {
  const mobile = useMediaQuery(MOBILE_QUERY);
  const [hint] = useState(readHint);
  const [shape] = useState(() => layout(hint, comparing));
  const [instant] = useState(() => performance.now() - lastVisibleAt < 120);
  useEffect(() => {
    const started = performance.now();
    return () => {
      if (instant || performance.now() - started >= SHOW_DELAY_MS) lastVisibleAt = performance.now();
    };
  }, [instant]);
  const collapsed = loadingPanelCollapsed(shape, mobile, comparing !== undefined);
  const viewer = (
    <main
      className="app-shell skeleton-shell"
      data-mobile={mobile || undefined}
      data-inspector-collapsed={collapsed || undefined}
      data-instant={instant || undefined}
      aria-busy="true"
      aria-label={label}
      style={loadingStyle(shape, mobile)}
    >
      <span className="visually-hidden" role="status">
        {label}…
      </span>
      {mobile ? (
        <PhoneSkeleton hint={hint} tab={shape.tab} />
      ) : (
        <DesktopSkeleton
          hint={hint}
          stepsWidth={shape.stepsWidth}
          tab={shape.tab}
          collapsed={collapsed}
          compare={suite || comparing !== undefined}
          tiles={comparing ?? (suite ? shape.tiles : 0)}
        />
      )}
    </main>
  );
  if (!suite || mobile) return viewer;
  return (
    <div className="suite-workspace skeleton-suite" data-instant={instant || undefined}>
      <SuiteSidebarSkeleton title={hint?.title} runs={hint?.runs} />
      <div className="suite-viewer">{viewer}</div>
    </div>
  );
}

/** The editor dock's saved height, clamped the way the loaded editor clamps it. */
function savedDockHeight() {
  const saved = Number(readStorage(EDITOR_DOCK.storageKey));
  const { height: fallback, min } = EDITOR_DOCK;
  return Math.round(
    Math.min(Math.max(Number.isFinite(saved) && saved > 0 ? saved : fallback, min), Math.max(min, viewportHeight() * 0.65)),
  );
}

/** why: the loaded editor's More menu holds at least this item, so the loading top bar draws the same button in place. */
const LOADING_EDITOR_MENU: TopbarMenuItem[] = [
  { label: 'Keyboard shortcuts', icon: <KeyboardIcon aria-hidden="true" />, onSelect: () => undefined, shortcut: '?', disabled: true },
];

/**
 * Edit loads draw the loaded editor's own shell (editor-layout.css): the real top bar, the stage frame at its final
 * rect beside the inspector column, the 1 px resizer row and the dock at its saved height, so nothing moves when the
 * editor arrives. Phones draw the phone editor the same way (PhoneEditorSkeleton), with the cached edits' lanes.
 */
export function EditorSkeleton({
  id,
  meta,
  edits,
  steps,
}: {
  id: string;
  meta?: { title?: string; viewport?: { width: number; height: number }; duration?: number } | undefined;
  /** The last edits seen for this replay, while the fresh copy loads: their lanes are drawn where they will be. */
  edits?: ReplayEdits | undefined;
  /** The recording's steps once its bundle is in: the clip's step tints. */
  steps?: readonly ReplayStep[] | undefined;
}) {
  const { enabled: cursorCustomization } = useBetaFlag('cursorCustomization');
  const mobile = useMediaQuery(MOBILE_QUERY);
  const [stored] = useState(readHint);
  // why: from the viewer the bundle is already cached, so its real title and frame shape replace the guess.
  const hint = meta
    ? { ...stored, id, ...(meta.title ? { title: meta.title } : {}), ...(meta.viewport ? { viewport: meta.viewport } : {}) }
    : stored;
  const [height] = useState(savedDockHeight);
  const style = { '--dock-height': `${height}px`, '--sk-ratio': String(layout(hint).ratio) } as CSSProperties;
  const poster = hint?.poster ?? openStillUrl(id);
  if (mobile) {
    return (
      <main
        className="app-shell skeleton-shell editor-loading"
        data-mobile=""
        aria-busy="true"
        aria-label="Loading editor"
        data-testid="editor-skeleton"
        style={style}
      >
        <span className="visually-hidden" role="status">
          Loading editor…
        </span>
        <PhoneEditorSkeleton
          title={hint?.title ?? 'Replay'}
          frame={<PlayerSkeleton poster={poster} />}
          duration={meta?.duration}
          edits={edits}
          steps={steps}
          progress={<ProgressHint />}
        />
      </main>
    );
  }
  return (
    <main
      className="app-shell editor-shell skeleton-shell editor-loading"
      aria-busy="true"
      aria-label="Loading editor"
      data-testid="editor-skeleton"
      style={style}
    >
      <span className="visually-hidden" role="status">
        Loading editor…
      </span>
      <Topbar
        title={hint?.title ?? 'Replay'}
        prefix="Edit"
        backHref={replayHref(id)}
        backLabel="Back to the replay"
        status={<ProgressHint />}
        actions={<TopbarActionsSkeleton />}
        menuItems={LOADING_EDITOR_MENU}
        alwaysMenu
      />
      <section className="editor-stage" aria-hidden="true">
        <PlayerSkeleton poster={poster} />
        {cursorCustomization ? (
          <aside className="editor-presentation">
            <InspectorSkeleton />
          </aside>
        ) : null}
      </section>
      <div className="inspector-resizer" aria-hidden="true">
        <span className="inspector-resizer-line" />
      </div>
      <DockSkeleton duration={meta?.duration} edits={edits} steps={steps} />
    </main>
  );
}

/** The thin line under the top bar after 1.2 s: indeterminate, or the share downloaded when the size is known. */
function ProgressHint() {
  const progress = useLoadProgress();
  const share = progress?.total ? Math.min(1, progress.loaded / progress.total) : undefined;
  const { track, bar, visible } = useLoadingProgressMotion(share);
  return (
    <span
      ref={track}
      className="sk-progress"
      data-visible={visible || undefined}
      data-determinate={share === undefined ? undefined : ''}
      aria-hidden="true"
    >
      <span ref={bar} style={share === undefined ? undefined : { transform: `scaleX(${share})` }} />
    </span>
  );
}

/** The player: the stage's canvas, the recording's frame at its aspect ratio (as the viewer fits it), a faint play glyph. */
function PlayerSkeleton({ poster }: { poster?: string | undefined }) {
  // why: a still that is not rendered yet (or posters are off) leaves the plain frame, not a broken image.
  const [failed, setFailed] = useState<string>();
  return (
    <div className="stage-wrap">
      <div className="player-stage sk-stage">
        <div className="sk-frame">
          {poster && failed !== poster ? (
            <img className="sk-poster" src={poster} alt="" decoding="sync" draggable={false} onError={() => setFailed(poster)} />
          ) : null}
        </div>
      </div>
    </div>
  );
}

function DesktopSkeleton({
  hint,
  stepsWidth,
  tab,
  collapsed,
  compare,
  tiles,
}: {
  hint: OpenHint | undefined;
  tab: string;
  stepsWidth: number | undefined;
  collapsed: boolean;
  /** A suite or comparison: the bar has the layout switch, and the title is the focused recording's, not yet known. */
  compare: boolean;
  /** Recordings a suite's Grid compares (0 when it opens on one run). */
  tiles: number;
}) {
  return (
    <>
      <LoadingTopbar title={compare ? undefined : hint?.title} mobile={false} compare={compare} progress={<ProgressHint />} />
      <div
        className={hint?.steps === 0 ? 'workspace no-steps' : 'workspace'}
        aria-hidden="true"
        style={stepsWidth === undefined ? undefined : ({ '--steps-width': `${stepsWidth}px` } as CSSProperties)}
      >
        <section className="player-region">
          <StageSkeleton tiles={tiles} poster={hint?.poster} />
          <LoadingTransport steps={hint?.steps} />
        </section>
        {hint?.steps === 0 ? null : (
          <>
            <span />
            <LoadingRail steps={hint?.steps} />
          </>
        )}
      </div>
      {collapsed ? null : <div className="skeleton-divider" aria-hidden="true" />}
      <div className="inspector" aria-hidden="true">
        <LoadingTabs mobile={false} steps={hint?.steps} tab={tab} />
        {collapsed ? null : <LoadingPanel tab={tab} />}
      </div>
    </>
  );
}

/** The stage while loading: a comparison's Grid of tiles under its headline row, else the one recording's frame. */
function StageSkeleton({ tiles, poster }: { tiles: number; poster: string | undefined }) {
  if (tiles < 2) return <PlayerSkeleton poster={poster} />;
  return (
    <>
      {/* why: two or more recordings open in the Compare view, whose summary headline sits over the stage. */}
      <div className="sk-headline" />
      <TilesSkeleton count={tiles} />
    </>
  );
}

function PhoneSkeleton({ hint, tab }: { hint: OpenHint | undefined; tab: string }) {
  return (
    <>
      <LoadingTopbar title={hint?.title} mobile progress={<ProgressHint />} />
      <div className="workspace" aria-hidden="true">
        <section className="player-region">
          <PlayerSkeleton poster={hint?.poster} />
          <LoadingTransport steps={hint?.steps} />
        </section>
      </div>
      <div className="inspector" aria-hidden="true">
        <div className="sheet-handle" aria-hidden="true">
          <span className="sheet-grip" />
        </div>
        <LoadingTabs mobile steps={hint?.steps} tab={tab} />
        <LoadingPanel tab={tab} />
      </div>
    </>
  );
}

/**
 * Loading is a single layout, replaced as soon as content is ready, or once the page transition flying to it lands.
 * CSS delays its entrance for fast loads.
 */
export function LoadingSwap({ ready, skeleton, children }: { ready: boolean; skeleton: ReactNode; children: ReactNode }) {
  return <>{useLandedContent(ready) ? children : skeleton}</>;
}
