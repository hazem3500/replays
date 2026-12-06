import { type RefObject, useEffect, useEffectEvent } from 'react';

import type { Playback } from '../player.ts';
import { shortcutFor } from '../shortcuts.ts';
import type { ViewerActions } from '../viewer/context.ts';
import type { Speed } from '../playback/types.ts';
import { APP_PLAYBACK_SPEEDS, appPlaybackSpeed } from '../viewer/playback-speeds.ts';

/** True inside an open dialog or menu: its own keys win, and the run's shortcuts wait until it closes. */
export function insideOverlay(target: EventTarget | null) {
  return target instanceof Element && Boolean(target.closest('[role="dialog"], [role="alertdialog"], [role="menu"], dialog'));
}

export interface ViewerKeyOptions {
  player: Playback;
  actions: ViewerActions;
  /** The shortcut sheet is open: every key belongs to it. */
  paused: RefObject<boolean>;
  collapsed: RefObject<boolean>;
  hidden: boolean;
  setCollapsed: (next: boolean, persist?: boolean) => void;
  onSpeedKey: (speed: Speed) => void;
  startComment: RefObject<(() => void) | undefined>;
  /** Part of a suite or comparison, whose own keys move between runs; elsewhere Shift J and K say there is nowhere to go. */
  inRunSet: boolean;
}

/**
 * The run's keyboard grammar (shortcuts.ts): J/K steps, E errors, C the cause, [ ] chapters, 1 to 3 inspector tabs,
 * Space, speed, fullscreen and the sheet. Keys never fire while typing, in the editor's fields or inside a dialog.
 */
export function useViewerKeys(options: ViewerKeyOptions) {
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const { player, actions, paused, collapsed, hidden, setCollapsed, onSpeedKey, startComment, inRunSet } = options;
    if (event.defaultPrevented || paused.current || insideOverlay(event.target)) return;
    const action = shortcutFor(event, event.target instanceof HTMLElement ? event.target : null);
    if (!action) return;
    const seekBy = (delta: number) => player.seek(player.getTime() + delta);
    const openTab = (tab: 'console' | 'network' | 'performance') => {
      // Tab keys land in the panel: unfold it first, for this action only.
      if (collapsed.current) setCollapsed(false, false);
      actions.setTab(tab);
    };
    const run: Partial<Record<typeof action, (() => void) | undefined>> = {
      'play-pause': () => player.playPause(),
      'seek-back': () => seekBy(-1000),
      'seek-forward': () => seekBy(1000),
      'seek-back-long': () => seekBy(-5000),
      'seek-forward-long': () => seekBy(5000),
      'previous-step': actions.goToPreviousStep,
      'next-step': actions.goToNextStep,
      'previous-chapter': actions.goToChapter && (() => actions.goToChapter?.(-1)),
      'next-chapter': actions.goToChapter && (() => actions.goToChapter?.(1)),
      cause: actions.goToCause,
      'next-error': actions.goToNextError,
      'previous-error': actions.goToPreviousError,
      'speed-up': () => onSpeedKey(stepSpeed(player, 1)),
      'speed-down': () => onSpeedKey(stepSpeed(player, -1)),
      'speed-reset': () => onSpeedKey(1),
      'console-tab': () => openTab('console'),
      'network-tab': () => openTab('network'),
      'performance-tab': () => openTab('performance'),
      fullscreen: actions.switchFullscreen,
      shortcuts: actions.openShortcuts,
      'switch-inspector': () => setCollapsed(hidden ? false : !collapsed.current, !hidden),
      'switch-captions': actions.switchCaptions,
      'add-comment': () => startComment.current?.(),
      ...(inRunSet
        ? {}
        : { 'next-run': () => actions.notify('Not part of a suite'), 'previous-run': () => actions.notify('Not part of a suite') }),
    };
    const handler = run[action];
    if (!handler) return;
    event.preventDefault();
    handler();
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);
}

/** One notch along APP_PLAYBACK_SPEEDS from the current speed, clamped at both ends. */
function stepSpeed(player: Playback, direction: 1 | -1): Speed {
  const current = APP_PLAYBACK_SPEEDS.indexOf(appPlaybackSpeed(player.getState().speed));
  const index = Math.min(APP_PLAYBACK_SPEEDS.length - 1, Math.max(0, current + direction));
  return APP_PLAYBACK_SPEEDS[index] ?? 1;
}
