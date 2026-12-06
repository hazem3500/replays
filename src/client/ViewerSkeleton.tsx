import './editor/skeleton.css';
import { DockSkeleton } from './editor/DockSkeleton.tsx';
import { TopbarActionsSkeleton } from './editor/EditorSkeletonParts.tsx';
import { useBetaFlag } from './settings/labs.ts';
import { InspectorSkeleton } from './editor/InspectorSkeleton.tsx';
import { PhoneEditorSkeleton } from './editor/PhoneEditorSkeleton.tsx';

import { type CSSProperties, type ReactNode, useEffect, useState } from 'react';

import type { ReplayEdits } from '../shared/edits.ts';
import type { ReplayStep } from '../shared/replay.ts';
import { BUILT_IN_VIEWS } from '../shared/views.ts';
import { useLandedContent } from './hooks/use-landed-content.ts';
import { MOBILE_QUERY, railOpensByDefault, railStepsFor, SHEET_QUERY, useMediaQuery } from './media.ts';
import { readStorage } from './storage.ts';
import { STANDARD_VIEW, viewSettingKey } from './views/settings.ts';
import { currentSearchParam } from './routing/navigate.ts';
import { LoadingPanel, LoadingRail, LoadingTabs, LoadingTopbar, LoadingTransport, ProgressHint } from './ViewerLoadingParts.tsx';
import { type OpenHint, openStillUrl, readHint } from './open-hint-data.ts';
import { replayHref } from './routing/links.ts';
import { StorySkeleton } from './viewer/StorySkeleton.tsx';
import { SuiteSidebarSkeleton, TilesSkeleton } from './SuiteLoadingParts.tsx';
import { KeyboardIcon } from 'lucide-react';
import { AnimatedIcon } from '@/components/animated-icon.tsx';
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

/** why: skeletons only render in the browser today, but a server render must not throw on `window`. */
function viewportHeight() {
  return typeof window === 'undefined' ? 800 : window.innerHeight;
}

const railView = (id: string) => {
  const preset = BUILT_IN_VIEWS.find((view) => view.id === id);
  return { openAt: preset?.openAt, steps: preset?.stage?.steps };
};

function savedInspectorHeight(view: string) {
  const saved = Number(readStorage(viewSettingKey(view, 'dock-height')));
  if (!Number.isFinite(saved) || saved <= 0) return;
  const max = Math.max(MIN_INSPECTOR_HEIGHT, Math.round(viewportHeight() * 0.6));
  return Math.round(Math.min(Math.max(saved, MIN_INSPECTOR_HEIGHT), max));
}

function savedStepsWidth(view: string) {
  const fold = readStorage(viewSettingKey(view, 'rail-collapsed'));
  if (fold === '1' || (fold !== '0' && !railOpensByDefault(railStepsFor(railView(view))))) return 0;
  const saved = Number(readStorage(STEPS_WIDTH_KEY));
  return Number.isFinite(saved) && saved > 0 ? saved : undefined;
}

function frameRatio(hint: OpenHint | undefined) {
  const viewport = hint?.viewport;
  return viewport && viewport.height > 0 ? viewport.width / viewport.height : 16 / 10;
}

function layout(hint: OpenHint | undefined) {
  // why: the replay's own profile is unknown until it loads, so the skeleton takes the view the URL names, else Standard.
  const view = currentSearchParam('view') ?? STANDARD_VIEW;
  const collapsed = readStorage(viewSettingKey(view, 'dock-collapsed')) === '1';
  // why: a suite with two or more recordings opens comparing them in its Grid, unless its address names one run.
  const tiles = /\/s\/[^/]+\/r\//.test(location.pathname) ? 0 : (hint?.recordings ?? 0);
  const tab = readStorage(viewSettingKey(view, 'tab')) || DEFAULT_TAB;
  const story = railView(view).openAt === 'first-error';
  return { height: savedInspectorHeight(view), collapsed, stepsWidth: savedStepsWidth(view), ratio: frameRatio(hint), tiles, tab, story };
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
  const sheet = useMediaQuery(SHEET_QUERY);
  const [hint] = useState(readHint);
  const [shape] = useState(() => layout(hint));
  const [instant] = useState(() => performance.now() - lastVisibleAt < 120);
  useEffect(() => {
    const started = performance.now();
    return () => {
      if (instant || performance.now() - started >= SHOW_DELAY_MS) lastVisibleAt = performance.now();
    };
  }, [instant]);
  const viewer = (
    <main
      className="app-shell skeleton-shell"
      data-mobile={mobile || undefined}
      data-inspector-collapsed={shape.collapsed || undefined}
      data-instant={instant || undefined}
      aria-busy="true"
      aria-label={label}
      style={loadingStyle(shape, mobile)}
    >
      <span className="visually-hidden" role="status">
        {label}…
      </span>
      {mobile ? (
        <PhoneSkeleton hint={hint} tab={shape.tab} sheet={sheet} collapsed={shape.collapsed} />
      ) : (
        <DesktopSkeleton
          hint={hint}
          stepsWidth={shape.stepsWidth}
          tab={shape.tab}
          collapsed={shape.collapsed}
          {...grid(shape, suite, comparing)}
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

function grid(shape: ReturnType<typeof layout>, suite: boolean, comparing: number | undefined) {
  if (comparing !== undefined) return { story: false, compare: true, tiles: comparing };
  if (suite) return { story: false, compare: true, tiles: shape.tiles };
  return { story: shape.story, compare: false, tiles: 0 };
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
          ) : (
            <span className="sk-page" aria-hidden="true">
              <span className="sk-page-bar" />
              <AnimatedIcon name="mouse-pointer-2" className="sk-cursor" />
            </span>
          )}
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
  story,
  compare,
  tiles,
}: {
  hint: OpenHint | undefined;
  tab: string;
  stepsWidth: number | undefined;
  collapsed: boolean;
  /** The view opens on the failure, so the story column beside the player is reserved. */
  story: boolean;
  /** A suite or comparison: the bar has the layout switch, and the title is the focused recording's, not yet known. */
  compare: boolean;
  /** Recordings a suite's Grid compares (0 when it opens on one run). */
  tiles: number;
}) {
  const known: Partial<OpenHint> = hint ?? {};
  const { steps } = known;
  return (
    <>
      <LoadingTopbar title={compare ? undefined : known.title} mobile={false} compare={compare} progress={<ProgressHint />} />
      <div
        className={steps === 0 ? 'workspace no-steps' : 'workspace'}
        aria-hidden="true"
        style={stepsWidth === undefined ? undefined : ({ '--steps-width': `${stepsWidth}px` } as CSSProperties)}
      >
        <section className="player-region" data-story={story || undefined}>
          <StageSkeleton tiles={tiles} poster={known.poster} />
          <LoadingTransport steps={steps} timeline={known.timeline} />
          {story ? <StorySkeleton failed={known.failed} /> : null}
        </section>
        {steps === 0 ? null : (
          <>
            <span />
            <LoadingRail steps={steps} />
          </>
        )}
      </div>
      {collapsed ? null : <div className="skeleton-divider" aria-hidden="true" />}
      <div className="inspector" aria-hidden="true">
        <LoadingTabs mobile={false} steps={steps} tab={tab} />
        {collapsed ? null : <LoadingPanel />}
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

function PhoneSkeleton({ hint, tab, sheet, collapsed }: { hint: OpenHint | undefined; tab: string; sheet: boolean; collapsed: boolean }) {
  return (
    <>
      <LoadingTopbar title={hint?.title} mobile progress={<ProgressHint />} />
      <div className="workspace" aria-hidden="true">
        <section className="player-region">
          <PlayerSkeleton poster={hint?.poster} />
          <LoadingTransport steps={hint?.steps} timeline={hint?.timeline} />
        </section>
      </div>
      <div
        className="inspector"
        aria-hidden="true"
        data-sheet={sheet ? '' : undefined}
        data-collapsed={sheet && collapsed ? '' : undefined}
      >
        <LoadingTabs mobile steps={hint?.steps} tab={tab} />
        <LoadingPanel />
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
