export type ShortcutAction =
  | 'play-pause'
  | 'seek-back'
  | 'seek-forward'
  | 'seek-back-long'
  | 'seek-forward-long'
  | 'previous-step'
  | 'next-step'
  | 'previous-chapter'
  | 'next-chapter'
  | 'cause'
  | 'next-difference'
  | 'next-error'
  | 'previous-error'
  | 'speed-up'
  | 'speed-down'
  | 'speed-reset'
  | 'console-tab'
  | 'network-tab'
  | 'performance-tab'
  | 'fullscreen'
  | 'switch-inspector'
  | 'switch-captions'
  | 'add-comment'
  | 'next-run'
  | 'previous-run'
  | 'next-view'
  | 'previous-view'
  | 'shortcuts';

export interface KeyLike {
  key: string;
  /** Physical key, for Shift+0 (which types ")" only on some layouts). */
  code?: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

export interface TargetLike {
  tagName?: string;
  type?: string;
  isContentEditable?: boolean;
}

const NON_TEXT_INPUTS = new Set(['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file', 'image']);

/** True while the user is typing, when shortcuts must stay out of the way. */
export function isTypingTarget(target: TargetLike | null | undefined) {
  if (!target) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName?.toLowerCase();
  if (tag === 'textarea' || tag === 'select') return true;
  return tag === 'input' && !NON_TEXT_INPUTS.has((target.type ?? 'text').toLowerCase());
}

/** Space/Enter on a button with the keyboard cursor activate that button, not a shortcut. */
function activatesTarget(event: KeyLike, target: TargetLike | null | undefined) {
  const tag = target?.tagName?.toLowerCase();
  return (event.key === ' ' || event.key === 'Enter') && (tag === 'button' || tag === 'a' || tag === 'summary');
}

export function shortcutFor(event: KeyLike, target?: TargetLike | null): ShortcutAction | undefined {
  if (event.ctrlKey || event.metaKey || event.altKey) return undefined;
  if (isTypingTarget(target) || activatesTarget(event, target)) return undefined;
  if (event.shiftKey && event.code === 'Digit0') return 'speed-reset';
  switch (event.key) {
    case ' ':
      return 'play-pause';
    case 'ArrowLeft':
      return event.shiftKey ? 'seek-back-long' : 'seek-back';
    case 'ArrowRight':
      return event.shiftKey ? 'seek-forward-long' : 'seek-forward';
    // why: J and K step like a reader moves through lines; with Shift they move between runs in a suite or comparison.
    case 'j':
      return 'next-step';
    case 'J':
      return event.shiftKey ? 'next-run' : 'next-step';
    case 'k':
      return 'previous-step';
    case 'K':
      return event.shiftKey ? 'previous-run' : 'previous-step';
    case '[':
      return 'previous-chapter';
    case ']':
      return 'next-chapter';
    case 'e':
      return 'next-error';
    case 'E':
      return event.shiftKey ? 'previous-error' : 'next-error';
    case 'c':
      return 'cause';
    case 'C':
      return event.shiftKey ? 'switch-captions' : 'cause';
    // Matched on the produced character, so any layout that types < and > works.
    case '>':
      return 'speed-up';
    case '<':
      return 'speed-down';
    case ')':
      return event.shiftKey ? 'speed-reset' : undefined;
    case '1':
      return 'console-tab';
    case '2':
      return 'network-tab';
    case '3':
      return 'performance-tab';
    // Comparison only: the next place the two runs part.
    case 'n':
    case 'N':
      return 'next-difference';
    case 'm':
    case 'M':
      return 'add-comment';
    case 'f':
    case 'F':
      return 'fullscreen';
    case 'v':
      return 'next-view';
    case 'V':
      return event.shiftKey ? 'previous-view' : 'next-view';
    case '\\':
      return 'switch-inspector';
    case '?':
      return 'shortcuts';
    default:
      return undefined;
  }
}

/** `feature`: shown only where that feature is on (the help sheet filters by it). */
export interface ShortcutItem {
  keys: string[];
  label: string;
  feature?: 'comments';
  /** The keys are the two directions of one action (back and forward), not alternatives for the same key. */
  pair?: true;
}

export const SHORTCUT_GROUPS: Array<{ title: string; items: ShortcutItem[] }> = [
  {
    title: 'Move through the run',
    items: [
      { keys: ['J', 'K'], label: 'Next / previous step', pair: true },
      { keys: ['E', 'Shift E'], label: 'Next / previous error', pair: true },
      { keys: ['C'], label: 'Go to the cause of the failure' },
      { keys: ['[', ']'], label: 'Previous / next chapter', pair: true },
      { keys: ['M'], label: 'Comment at the current time', feature: 'comments' },
    ],
  },
  {
    title: 'Playback',
    items: [
      { keys: ['Space'], label: 'Play or pause' },
      { keys: ['←', '→'], label: 'Seek 1 second', pair: true },
      { keys: ['Shift ←', 'Shift →'], label: 'Seek 5 seconds', pair: true },
      { keys: ['<', '>'], label: 'Speed down / up', pair: true },
      { keys: ['Shift 0'], label: 'Reset speed' },
      { keys: ['F'], label: 'Fullscreen' },
      { keys: ['Shift C'], label: 'Step captions on the player' },
    ],
  },
  {
    title: 'Inspect',
    items: [
      { keys: ['1'], label: 'Console tab' },
      { keys: ['2'], label: 'Network tab' },
      { keys: ['3'], label: 'Performance tab' },
      { keys: ['↑', '↓'], label: 'Previous / next request (on a Network row)', pair: true },
      { keys: ['Esc'], label: 'Close the open request' },
      { keys: ['\\'], label: 'Collapse or expand the panel' },
      { keys: ['V', 'Shift V'], label: 'Next / previous view', pair: true },
    ],
  },
  {
    title: 'Suites and comparisons',
    items: [
      { keys: ['Shift J', 'Shift K'], label: 'Next / previous run', pair: true },
      { keys: ['N'], label: 'Next difference (comparing two runs)' },
    ],
  },
  {
    title: 'Anywhere',
    items: [
      { keys: ['MOD K'], label: 'Command palette' },
      { keys: ['?'], label: 'Show shortcuts' },
    ],
  },
];

/** The key cap(s) shown for an action in tooltips: one source of truth with the switch above. */
const SHORTCUT_LABELS: Record<ShortcutAction, string> = {
  'play-pause': 'Space',
  'seek-back': '←',
  'seek-forward': '→',
  'seek-back-long': 'Shift ←',
  'seek-forward-long': 'Shift →',
  'previous-step': 'K',
  'next-step': 'J',
  'previous-chapter': '[',
  'next-chapter': ']',
  cause: 'C',
  'next-difference': 'N',
  'next-error': 'E',
  'previous-error': 'Shift E',
  'speed-up': '>',
  'speed-down': '<',
  'speed-reset': 'Shift 0',
  'console-tab': '1',
  'network-tab': '2',
  'performance-tab': '3',
  fullscreen: 'F',
  'switch-inspector': '\\',
  'switch-captions': 'Shift C',
  'add-comment': 'M',
  'next-run': 'Shift J',
  'previous-run': 'Shift K',
  'next-view': 'V',
  'previous-view': 'Shift V',
  shortcuts: '?',
};

export function shortcutLabel(action: ShortcutAction) {
  return SHORTCUT_LABELS[action];
}

/** macOS / iOS: ⌘ instead of Ctrl in key caps. */
export function isMacPlatform() {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
}

/** The command palette's key cap: ⌘K on Apple platforms, Ctrl K elsewhere (use-command-palette.ts handles it). */
export function indexSearchShortcut() {
  return isMacPlatform() ? '⌘K' : 'Ctrl K';
}

/** A key cap as shown: SHORTCUT_GROUPS writes the platform's modifier chord as 'MOD K'. */
export function keyCap(key: string) {
  return key === 'MOD K' ? indexSearchShortcut() : key;
}
/** Focuses the replay index's search (IndexHeader.tsx). */
export const INDEX_SEARCH_ALT_KEY = '/';
