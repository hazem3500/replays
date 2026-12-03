/*
 * The page side of app panels: `window.__REPLAYS_PANELS__` writes here, and each flush takes what changed. Pure and
 * dependency free so the injected recorder and the browser recorder share it. Event times are whatever clock `now`
 * returns (epoch ms); the bundle builders move them to ms from the first rrweb event.
 */
import type { ReplayPanel, ReplayPanelEvent, ReplayPanels } from '../shared/panels.ts';

// why: the recorder bundle may not import shared source at runtime, so these mirror PANEL_LIMITS (a test keeps them equal).
export const PANEL_CAPS = {
  panels: 8,
  titleLength: 60,
  columns: 6,
  rows: 200,
  cellLength: 200,
  chips: 200,
  events: 2000,
  labelLength: 160,
  kindLength: 40,
  dataKeys: 12,
  bytes: 256 * 1024,
} as const;

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const DATA_KEY = /^[A-Za-z_][A-Za-z0-9_.-]{0,39}$/;
const STATES = ['enabled', 'disabled', 'unknown', 'ok', 'warn', 'error'];
const LEVELS = ['info', 'warn', 'error'];
const ROW_STATUS = ['ok', 'warn', 'error', 'muted'];

type Scalar = string | number | boolean | null;

/** What a page hands to `set` and `event`; anything outside the format is trimmed or ignored, never thrown. */
export interface PanelSetInput {
  title?: unknown;
  summary?: unknown;
  chips?: unknown;
}
export interface PanelEventInput {
  label?: unknown;
  level?: unknown;
  kind?: unknown;
  data?: unknown;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown, max: number) => (typeof value === 'string' && value ? value.slice(0, max) : undefined);

function scalar(value: unknown): Scalar {
  if (typeof value === 'string') return value.slice(0, PANEL_CAPS.cellLength);
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value;
  return null;
}

function summaryOf(value: unknown): ReplayPanel['summary'] {
  if (!isObject(value) || !Array.isArray(value.columns)) return undefined;
  const columns = value.columns
    .slice(0, PANEL_CAPS.columns)
    .map((column) => text(column, PANEL_CAPS.cellLength) ?? (String(column ?? '').slice(0, PANEL_CAPS.cellLength) || '-'));
  if (!columns.length || !Array.isArray(value.rows)) return undefined;
  const rows = value.rows
    .slice(0, PANEL_CAPS.rows)
    .filter(Array.isArray)
    .map((row: unknown[]) => columns.map((_, index) => scalar(row[index])));
  const status = Array.isArray(value.status)
    ? value.status.slice(0, rows.length).map((item) => (ROW_STATUS.includes(item as string) ? (item as 'ok') : 'muted'))
    : undefined;
  return { columns, rows, ...(status?.length ? { status } : {}) };
}

function chipsOf(value: unknown): ReplayPanel['chips'] {
  if (!Array.isArray(value)) return undefined;
  const chips: NonNullable<ReplayPanel['chips']> = [];
  for (const chip of value.slice(0, PANEL_CAPS.chips)) {
    const label = isObject(chip) ? text(chip.label, PANEL_CAPS.labelLength) : undefined;
    if (label) chips.push({ label, state: STATES.includes(chip.state as string) ? (chip.state as 'ok') : 'unknown' });
  }
  return chips;
}

function dataOf(value: unknown): ReplayPanelEvent['data'] {
  if (!isObject(value)) return undefined;
  const data: Record<string, Scalar> = {};
  for (const [key, item] of Object.entries(value)) {
    if (Object.keys(data).length >= PANEL_CAPS.dataKeys) break;
    if (DATA_KEY.test(key) && (item === null || ['string', 'number', 'boolean'].includes(typeof item))) data[key] = scalar(item);
  }
  return Object.keys(data).length ? data : undefined;
}

interface PanelState {
  title?: string;
  observedFrom?: number;
  summary?: ReplayPanel['summary'];
  chips?: ReplayPanel['chips'];
  events: ReplayPanelEvent[];
  dropped: number;
  dirty: boolean;
}

/** A panel's pieces as they travel from the page to the recorder: `at` is still on the page clock. */
export type PanelsChunk = Array<Omit<ReplayPanel, 'title'> & { title?: string }>;

function pushEvent(state: Pick<PanelState, 'events' | 'dropped'>, event: ReplayPanelEvent) {
  state.events.push(event);
  const over = state.events.length - PANEL_CAPS.events;
  if (over > 0) {
    state.events.splice(0, over);
    state.dropped += over;
  }
}

export function createPanelsBuffer(now: () => number = Date.now) {
  const panels = new Map<string, PanelState>();
  const stateOf = (id: unknown) => {
    if (typeof id !== 'string' || !ID.test(id)) return undefined;
    let state = panels.get(id);
    if (!state && panels.size < PANEL_CAPS.panels) {
      state = { events: [], dropped: 0, dirty: false };
      panels.set(id, state);
    }
    return state;
  };
  return {
    event(id: unknown, input: PanelEventInput) {
      const label = isObject(input) ? text(input.label, PANEL_CAPS.labelLength) : undefined;
      const state = label ? stateOf(id) : undefined;
      if (!state || !label) return;
      const level = LEVELS.includes(input.level as string) ? (input.level as 'info') : undefined;
      const kind = text(input.kind, PANEL_CAPS.kindLength);
      const data = dataOf(input.data);
      state.observedFrom ??= now();
      pushEvent(state, { at: now(), label, ...(level ? { level } : {}), ...(kind ? { kind } : {}), ...(data ? { data } : {}) });
      state.dirty = true;
    },
    set(id: unknown, input: PanelSetInput) {
      const state = stateOf(id);
      if (!state || !isObject(input)) return;
      const title = text(input.title, PANEL_CAPS.titleLength);
      state.observedFrom ??= now();
      if (title) state.title = title;
      if ('summary' in input) state.summary = summaryOf(input.summary);
      if ('chips' in input) state.chips = chipsOf(input.chips);
      state.dirty = true;
    },
    /** What changed since the last take (new events, the latest title, summary and chips), or nothing. */
    take(): PanelsChunk | undefined {
      const items: PanelsChunk = [];
      for (const [id, state] of panels) {
        if (!state.dirty) continue;
        items.push({
          id,
          observedFrom: state.observedFrom ?? now(),
          ...(state.title ? { title: state.title } : {}),
          ...(state.summary ? { summary: state.summary } : {}),
          ...(state.chips ? { chips: state.chips } : {}),
          ...(state.events.length ? { events: state.events } : {}),
          ...(state.dropped ? { dropped: state.dropped } : {}),
        });
        state.events = [];
        state.dropped = 0;
        state.dirty = false;
      }
      return items.length ? items : undefined;
    },
  };
}

/** Folds page chunks into one panel list, newest summary and chips winning, oldest events dropped past the caps. */
export function mergePanelsChunk(into: Map<string, PanelsChunk[number]>, chunk: PanelsChunk | undefined) {
  for (const incoming of Array.isArray(chunk) ? chunk : []) {
    if (!isObject(incoming) || typeof incoming.id !== 'string' || !ID.test(incoming.id)) continue;
    let panel = into.get(incoming.id);
    if (!panel) {
      if (into.size >= PANEL_CAPS.panels) continue;
      panel = { id: incoming.id, observedFrom: Number.isFinite(incoming.observedFrom) ? incoming.observedFrom : Number.NaN };
      into.set(incoming.id, panel);
    }
    if (Number.isFinite(incoming.observedFrom))
      panel.observedFrom = Number.isFinite(panel.observedFrom)
        ? Math.min(panel.observedFrom, incoming.observedFrom)
        : incoming.observedFrom;
    if (incoming.title) panel.title = incoming.title;
    if (incoming.summary) panel.summary = incoming.summary;
    if (incoming.chips) panel.chips = incoming.chips;
    const state = { events: panel.events ?? [], dropped: panel.dropped ?? 0 };
    state.dropped += Number.isInteger(incoming.dropped) ? (incoming.dropped as number) : 0;
    for (const event of incoming.events ?? []) pushEvent(state, event);
    if (state.events.length) panel.events = state.events;
    if (state.dropped) panel.dropped = state.dropped;
  }
}

/**
 * The panel list as a bundle track: every `at` becomes ms from `origin`, each panel gets a title, and the oldest events
 * go until the track fits PANEL_CAPS.bytes. `redact` runs on the result by the caller.
 */
export function finishPanels(items: Iterable<PanelsChunk[number]>, origin: number): ReplayPanels | undefined {
  const list: ReplayPanel[] = [...items].slice(0, PANEL_CAPS.panels).map((panel) => ({
    ...panel,
    title: panel.title ?? panel.id,
    observedFrom: Math.max(0, Math.round((Number.isFinite(panel.observedFrom) ? panel.observedFrom : origin) - origin)),
    ...(panel.events
      ? { events: panel.events.map((event) => ({ ...event, at: Math.max(0, Math.round(event.at - origin)) })).sort((a, b) => a.at - b.at) }
      : {}),
  }));
  if (!list.length) return undefined;
  const result: ReplayPanels = { version: 1, items: list };
  const size = () => new TextEncoder().encode(JSON.stringify(result)).length;
  while (size() > PANEL_CAPS.bytes) {
    const biggest = list.reduce((best, panel) => ((panel.events?.length ?? 0) > (best.events?.length ?? 0) ? panel : best));
    if (!biggest.events?.length) break;
    const cut = Math.max(1, Math.ceil(biggest.events.length / 10));
    biggest.events.splice(0, cut);
    biggest.dropped = (biggest.dropped ?? 0) + cut;
  }
  return result;
}

declare global {
  interface Window {
    /** Opt-in app panels: an app calls this only when it exists (see docs/recorder.md). */
    __REPLAYS_PANELS__?: {
      event(panelId: string, input: PanelEventInput): void;
      set(panelId: string, input: PanelSetInput): void;
    };
  }
}
