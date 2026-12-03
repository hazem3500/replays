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
