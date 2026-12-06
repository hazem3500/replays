import { createContext, useContext } from 'react';

import type { FrameBand } from './performance/frames.ts';
import type { ReplayStep } from '../../shared/replay.ts';
import type { ReplayError } from '../issues.ts';
import type { ProjectedHighlight } from '../../shared/highlights.ts';
import type { FocusTests } from '../../shared/run-focus.ts';
import type { FocusSpot } from './focus-marks.ts';
import type { Landing } from './story/first-failure.ts';
import type { Story } from './story/narrate.ts';
import type { StoryChapter } from './story/outline.ts';
import type { ThumbSource } from './scrubber/thumb.ts';

export type BuiltinInspectorTab = 'console' | 'network' | 'waterfall' | 'performance' | 'context';
/** A tab a client plugin registered: `plugin:<plugin>:<id>` (src/client/plugins/). */
export type PluginInspectorTab = `plugin:${string}`;
/** A tab a built-in viewer feature registered (src/client/plugins/features.tsx): comments. */
export type FeatureInspectorTab = 'comments';
/** A panel the app reported through `window.__REPLAYS_PANELS__`: `panel:<id>`. */
export type AppPanelInspectorTab = `panel:${string}`;
export type InspectorTab = BuiltinInspectorTab | PluginInspectorTab | FeatureInspectorTab | AppPanelInspectorTab;

const NAMED_TABS: readonly string[] = ['console', 'network', 'waterfall', 'performance', 'context', 'comments'];

/** A stored or preset tab id the inspector can show; anything else falls back to another tab. */
export function isInspectorTab(value: string | undefined): value is InspectorTab {
  return value !== undefined && (NAMED_TABS.includes(value) || /^plugin:\S+$/.test(value) || /^panel:[a-z0-9-]+$/.test(value));
}

/**
 * Viewer-level data and actions shared by the transport, header, step rail and shortcuts. The value is
 * stable for a replay: UI state that changes (the inspector tab, the expanded request) is passed to the
 * Inspector as props instead, so switching tabs does not re-render every consumer of this context.
 */
export interface ViewerActions {
  steps: ReplayStep[];
  errors: ReplayError[];
  setTab: (tab: InspectorTab) => void;
  /** `auto` is the selection Network makes on its own when it opens on a failure. */
  setExpandedRequest: (id: string | undefined, auto?: boolean) => void;
  goToStep: (index: number) => void;
  goToNextStep: () => void;
  goToPreviousStep: () => void;
  jumpToError: (error: ReplayError) => void;
  goToNextError: () => void;
  goToPreviousError: () => void;
  /** Seeks to the step that broke the run (story/cause.ts), or its first failure; absent where there is no story. */
  goToCause?: () => void;
  /** Seeks to the start of the next or previous story chapter; absent where there is no story. */
  goToChapter?: (direction: 1 | -1) => void;
  /** Copies a link to `at` (default: the playhead). */
  copyLink: (at?: number) => void;
  /** Copies the story as a Markdown bug report; absent with no story. */
  copyBugReport?: () => void;
  switchFullscreen: () => void;
  openShortcuts: () => void;
  notify: (message: string) => void;
  /** Step captions on the player (off until turned on; the choice is remembered). */
  captions: boolean;
  switchCaptions: () => void;
  /** Viewer-only step numbering (off by default); absent in editor contexts, never applied to saved captions or exports. */
  captionNumbers?: boolean;
  setCaptionNumbers?: (show: boolean) => void;
  /**
   * The saved edit list's version (src/shared/edits.ts editsVersion), '' when unedited: video exports always apply
   * the edits, and name this version so a running export keeps to it.
   */
  editsVersion?: string;
  /** The saved edits carry their own captions: they replace the step captions (and their switch). */
  editCaptions?: boolean;
  /** Saved navigation marks mapped onto the playback timeline. */
  highlights?: ProjectedHighlight[];
  /** The open view's built-in seek bar tracks (`core:steps`, `core:errors`, `core:highlights`); undefined shows all. */
  tracks?: readonly string[] | undefined;
  /** The open view's inspector tab order (views/resolve.ts `orderTabs`): listed tabs lead. */
  tabOrder?: readonly string[] | undefined;
  /** The replay or suite is about performance (shared/performance-focus.ts): frame rate shows on the player and in the Performance tab. */
  performanceFocused?: boolean;
  /** Frame rate per second of recording on the player's clock; empty when frame timing was not recorded. */
  frames?: readonly FrameBand[];
  /** The suite run's focus markers as row tests (src/shared/run-focus.ts); absent when the run marks nothing. */
  focus?: FocusTests;
  /** Where the marked requests and console messages happen, for the seek bar. */
  focusSpots?: readonly FocusSpot[];
  /** The run told as plain beats (story/narrate.ts); absent where the viewer shows no story (a comparison). */
  story?: Story;
  /** The run's chapters for the seek bar, comparisons included, so every timeline reads as the same story track. */
  chapters?: readonly StoryChapter[];
  /** Where the run opened for its first failure; absent when it opened anywhere else (start, permalink, editor). */
  landing?: Landing;
  /** The recording on the player's own clock, for the seek bar's hover preview and evidence band; absent when edits or a comparison retime it. */
  source?: ThumbSource;
}

export const ViewerContext = createContext<ViewerActions | null>(null);

export function useViewer() {
  const viewer = useContext(ViewerContext);
  if (!viewer) throw new Error('useViewer needs a ViewerContext provider');
  return viewer;
}
