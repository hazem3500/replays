import { readStorage, removeStorage, writeStorage } from '../storage.ts';

/** `DEFAULT_VIEW` (src/shared/views.ts) without that module, for code on the first page load (the skeleton). */
export const STANDARD_VIEW = 'standard';
/** `COMPARE_VIEW` (src/shared/views.ts), likewise: the view a comparison opens in. */
export const COMPARE_VIEW = 'compare';

/** What the viewer remembers per view, per browser. */
export type ViewSetting = 'dock-height' | 'dock-collapsed' | 'rail-collapsed' | 'tab';
const SETTINGS: readonly ViewSetting[] = ['dock-height', 'dock-collapsed', 'rail-collapsed', 'tab'];

/** The storage key of one view's setting: `replays-view:debug:tab`. */
export function viewSettingKey(view: string, setting: ViewSetting) {
  return `replays-view:${view}:${setting}`;
}

export function readViewSetting(view: string, setting: ViewSetting) {
  return readStorage(viewSettingKey(view, setting)) ?? undefined;
}

export function writeViewSetting(view: string, setting: ViewSetting, value: string) {
  writeStorage(viewSettingKey(view, setting), value);
}

/** `'1'` / `'0'` as a boolean; undefined when the person never set it. */
export function readViewFlag(view: string, setting: ViewSetting) {
  const saved = readViewSetting(view, setting);
  if (saved !== '1' && saved !== '0') return;
  return saved === '1';
}

export function writeViewFlag(view: string, setting: ViewSetting, value: boolean) {
  writeViewSetting(view, setting, value ? '1' : '0');
}

const CAPTIONS_KEY = 'replays-captions';

/** Step captions on or off, one choice for every replay; undefined until the person first picks. */
export function readCaptionsPreference() {
  const saved = readStorage(CAPTIONS_KEY);
  if (saved !== '1' && saved !== '0') return;
  return saved === '1';
}

export function writeCaptionsPreference(value: boolean) {
  writeStorage(CAPTIONS_KEY, value ? '1' : '0');
}

const SIDE_BY_SIDE_KEY = 'replays-compare-side-by-side';

/** Compare panels one column per recording (the default) or one column for the recording Showing picks. */
export function readSideBySide() {
  return readStorage(SIDE_BY_SIDE_KEY) !== '0';
}

export function writeSideBySide(value: boolean) {
  writeStorage(SIDE_BY_SIDE_KEY, value ? '1' : '0');
}

const splitWidthsKey = (count: number) => `replays-compare-split:${count}`;

/** The compare columns' relative widths for this many columns, as the person last dragged them; undefined means equal. */
export function readSplitWidths(count: number): number[] | undefined {
  try {
    const saved: unknown = JSON.parse(readStorage(splitWidthsKey(count)) ?? 'null');
    if (Array.isArray(saved) && saved.length === count && saved.every((part) => typeof part === 'number' && part > 0)) return saved;
  } catch {
    // why: a hand-edited or older value falls back to equal widths.
  }
  return;
}

export function writeSplitWidths(widths: readonly number[]) {
  writeStorage(splitWidthsKey(widths.length), JSON.stringify(widths.map((part) => Math.round(part * 1000) / 1000)));
}

export type TimelineTab = 'performance' | 'network';

/** The Performance key predates the per-tab choice, so a person's earlier collapse still holds there. */
const TIMELINE_COLLAPSED_KEYS: Readonly<Record<TimelineTab, string>> = {
  performance: 'replays-ribbon-collapsed',
  network: 'replays-network-timeline-collapsed',
};

const PHONE_QUERY = '(max-width: 600px)';

/** Network's timeline starts folded on a phone, where it would push the list below the fold; elsewhere it starts open. */
function opensFolded(tab: TimelineTab) {
  return tab === 'network' && typeof matchMedia === 'function' && matchMedia(PHONE_QUERY).matches;
}

/** Whether a tab's timeline is collapsed to its toggle, one choice per tab for every replay; until chosen, only phones fold Network. */
export function readTimelineCollapsed(tab: TimelineTab) {
  const saved = readStorage(TIMELINE_COLLAPSED_KEYS[tab]);
  return saved === null || saved === undefined ? opensFolded(tab) : saved === '1';
}

export function writeTimelineCollapsed(tab: TimelineTab, value: boolean) {
  writeStorage(TIMELINE_COLLAPSED_KEYS[tab], value ? '1' : '0');
}

/** "Reset this view": forget everything remembered for it, so it opens as its preset says. */
export function resetViewSettings(view: string) {
  for (const setting of SETTINGS) removeStorage(viewSettingKey(view, setting));
}
