import type { ReplayBundle, ReplayPanel, ReplayPanelEvent } from '../../../shared/replay.ts';

const PREFIX = 'panel:';

/** The inspector tab id of an app panel: `panel:<id>`; panel ids are slugs, so it never collides with a plugin tab. */
export const panelTabId = (id: string) => `${PREFIX}${id}`;

/** The panel id behind a tab id, or undefined for any other tab. */
export const panelIdOfTab = (tab: string) => (tab.startsWith(PREFIX) ? tab.slice(PREFIX.length) : undefined);

export const panelOf = (bundle: ReplayBundle, id: string): ReplayPanel | undefined => bundle.panels?.items.find((panel) => panel.id === id);

/** Every panel any of the recordings carries, once, in first-seen order: a comparison shows a tab when one side has it. */
export function panelTabs(bundles: readonly ReplayBundle[]): { id: string; title: string }[] {
  const seen = new Map<string, string>();
  for (const bundle of bundles) for (const panel of bundle.panels?.items ?? []) if (!seen.has(panel.id)) seen.set(panel.id, panel.title);
  return [...seen].map(([id, title]) => ({ id, title }));
}

/** The index of the latest event at or before `time`, or -1 before the first one. The events may arrive in any order. */
export function currentEventIndex(events: readonly ReplayPanelEvent[], time: number) {
  let best = -1;
  let bestAt = Number.NEGATIVE_INFINITY;
  for (const [index, event] of events.entries()) {
    if (event.at <= time && event.at >= bestAt) {
      best = index;
      bestAt = event.at;
    }
  }
  return best;
}

/**
 * Which state the panel shows at `time`: the index of the latest snapshot at or before it, -1 for the panel's own summary
 * and chips (from `observedFrom` until the first snapshot), undefined before `observedFrom`. A number, so a playhead
 * subscription re-renders only when the state changes.
 */
export function panelStateIndex(panel: Pick<ReplayPanel, 'observedFrom' | 'snapshots'>, time: number): number | undefined {
  if (time < panel.observedFrom) return undefined;
  let current = -1;
  for (const [index, snapshot] of (panel.snapshots ?? []).entries()) {
    if (snapshot.at > time) break;
    current = index;
  }
  return current;
}

/** The panel's own state, shown from `observedFrom` until the first snapshot: a summary, or chips. */
export const hasOwnPanelState = (panel: Pick<ReplayPanel, 'summary' | 'chips'>) =>
  Boolean(panel.chips?.length) || panel.summary !== undefined;

/**
 * The states the viewer can show, as `panelStateIndex` answers: -1 for the panel's own state unless the first snapshot
 * starts with it, then the last snapshot of each run at one time, since the later one wins. A snapshot after `duration`
 * is never reached by the playhead. "2 of 3" counts only these.
 */
export function reachablePanelStates(
  panel: Pick<ReplayPanel, 'observedFrom' | 'snapshots' | 'summary' | 'chips'>,
  duration = Number.POSITIVE_INFINITY,
): number[] {
  // invariant: snapshots are in time order, so the ones inside the recording are a prefix and keep their indices.
  const snapshots = (panel.snapshots ?? []).filter((snapshot) => snapshot.at <= duration);
  const ownShows = hasOwnPanelState(panel) && (snapshots[0] === undefined || snapshots[0].at > panel.observedFrom);
  const lastOfEachTime = snapshots.flatMap((snapshot, index) => (snapshots[index + 1]?.at === snapshot.at ? [] : [index]));
  return [...(ownShows ? [-1] : []), ...lastOfEachTime];
}
