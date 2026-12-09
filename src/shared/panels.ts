import { compileRedaction, type CompiledRedaction, type RedactionRules, redactText } from './redaction.ts';
import { assertFields, assertKnownKeys, isRecord, listOf, oneOf, wholeNumber } from './validate.ts';

export type PanelScalar = string | number | boolean | null;
export type PanelRowStatus = 'ok' | 'warn' | 'error' | 'muted';
export type PanelChipState = 'enabled' | 'disabled' | 'unknown' | 'ok' | 'warn' | 'error';
export type PanelEventLevel = 'info' | 'warn' | 'error';

export interface ReplayPanelSummary {
  columns: string[];
  rows: PanelScalar[][];
  /** One status per row, same order as `rows`; shorter lists leave the rest unmarked. */
  status?: PanelRowStatus[];
}

export interface ReplayPanelChip {
  label: string;
  state: PanelChipState;
}

export interface ReplayPanelEvent {
  /** Milliseconds from the first rrweb event. */
  at: number;
  label: string;
  level?: PanelEventLevel;
  kind?: string;
  data?: Record<string, PanelScalar>;
}

/** The panel's summary and chips from `at` until the next snapshot. */
export interface ReplayPanelSnapshot {
  /** Milliseconds from the first rrweb event. */
  at: number;
  summary?: ReplayPanelSummary;
  chips?: ReplayPanelChip[];
}

export interface ReplayPanel {
  id: string;
  title: string;
  /**
   * Milliseconds from the first rrweb event when the app first reported anything to this panel. Before it the viewer
   * says "Not observed yet", so a panel started mid recording never implies earlier observations.
   */
  observedFrom: number;
  /** Events the capture had to drop (oldest first) to stay inside the limits. */
  dropped?: number;
  summary?: ReplayPanelSummary;
  chips?: ReplayPanelChip[];
  /**
   * Later states, oldest first. Each replaces the summary and chips from its `at`, so the viewer shows the state at the
   * playhead; the top-level `summary` and `chips` hold from `observedFrom` until the first snapshot.
   */
  snapshots?: ReplayPanelSnapshot[];
  events?: ReplayPanelEvent[];
}

export interface ReplayPanels {
  version: 1;
  items: ReplayPanel[];
}

export const PANEL_LIMITS = {
  panels: 8,
  idLength: 40,
  titleLength: 60,
  columns: 6,
  rows: 200,
  cellLength: 200,
  chips: 200,
  events: 2000,
  snapshots: 100,
  labelLength: 160,
  kindLength: 40,
  dataKeys: 12,
  dataKeyLength: 40,
  dataValueLength: 200,
  bytes: 256 * 1024,
} as const;

export const PANEL_ROW_STATUSES = ['ok', 'warn', 'error', 'muted'] as const;
export const PANEL_CHIP_STATES = ['enabled', 'disabled', 'unknown', 'ok', 'warn', 'error'] as const;
export const PANEL_EVENT_LEVELS = ['info', 'warn', 'error'] as const;

const PANEL_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const DATA_KEY = /^[A-Za-z_][A-Za-z0-9_.-]{0,39}$/;

export const isPanelId = (value: unknown): value is string => typeof value === 'string' && PANEL_ID.test(value);

const text =
  (max: number, min = 1) =>
  (value: unknown) =>
    typeof value === 'string' && value.length >= min && value.length <= max;
const scalar = (value: unknown): value is PanelScalar =>
  value === null ||
  typeof value === 'boolean' ||
  (typeof value === 'number' && Number.isFinite(value)) ||
  (typeof value === 'string' && value.length <= PANEL_LIMITS.cellLength);

function assertPlain(value: unknown, where: string, depth = 0): void {
  if (depth > 8) throw new Error(`${where} is nested too deeply`);
  if (Array.isArray(value)) {
    for (const item of value) assertPlain(item, where, depth + 1);
    return;
  }
  if (value === null || typeof value !== 'object') return;
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) throw new Error(`${where} must be plain JSON`);
  for (const item of Object.values(value)) assertPlain(item, where, depth + 1);
}

function assertSummary(value: unknown, where: string) {
  if (!isRecord(value)) throw new Error(`${where} must be an object`);
  assertKnownKeys(value, new Set(['columns', 'rows', 'status']), where);
  const columns: unknown = value.columns;
  if (!listOf(text(PANEL_LIMITS.cellLength), PANEL_LIMITS.columns)(columns) || !Array.isArray(columns) || !columns.length)
    throw new Error(`${where}.columns must be 1-${PANEL_LIMITS.columns} non-empty strings`);
  const width = columns.length;
  const rows = value.rows;
  if (!Array.isArray(rows) || rows.length > PANEL_LIMITS.rows)
    throw new Error(`${where}.rows must be a list of at most ${PANEL_LIMITS.rows} rows`);
  for (const row of rows)
    if (!Array.isArray(row) || row.length !== width || !row.every(scalar))
      throw new Error(`${where}.rows must hold one short string, number, boolean or null per column`);
  if (value.status !== undefined && !listOf(oneOf(PANEL_ROW_STATUSES), PANEL_LIMITS.rows)(value.status))
    throw new Error(`${where}.status must list ok, warn, error or muted`);
  if (Array.isArray(value.status) && value.status.length > rows.length) throw new Error(`${where}.status must not be longer than rows`);
}

function assertEvent(value: unknown, where: string) {
  if (!isRecord(value)) throw new Error(`${where} must be an object`);
  assertKnownKeys(value, new Set(['at', 'label', 'level', 'kind', 'data']), where);
  if (typeof value.at !== 'number' || !Number.isFinite(value.at) || value.at < 0 || value.at > 2 ** 40)
    throw new Error(`${where}.at must be milliseconds from the first event`);
  assertFields(
    value,
    {
      label: [text(PANEL_LIMITS.labelLength), `must be 1-${PANEL_LIMITS.labelLength} characters`],
      level: [oneOf(PANEL_EVENT_LEVELS), 'must be info, warn or error'],
      kind: [text(PANEL_LIMITS.kindLength), `must be 1-${PANEL_LIMITS.kindLength} characters`],
    },
    where,
  );
  if (typeof value.label !== 'string') throw new Error(`${where}.label is required`);
  if (value.data === undefined) return;
  if (!isRecord(value.data)) throw new Error(`${where}.data must be an object`);
  const entries = Object.entries(value.data);
  if (entries.length > PANEL_LIMITS.dataKeys) throw new Error(`${where}.data has more than ${PANEL_LIMITS.dataKeys} keys`);
  for (const [key, item] of entries)
    if (!DATA_KEY.test(key) || !scalar(item)) throw new Error(`${where}.data must hold short scalars under simple keys`);
}

function assertChips(chips: unknown, where: string) {
  if (!Array.isArray(chips) || chips.length > PANEL_LIMITS.chips)
    throw new Error(`${where} must be a list of at most ${PANEL_LIMITS.chips} chips`);
  for (const [index, chip] of chips.entries()) {
    const at = `${where}[${index}]`;
    if (!isRecord(chip)) throw new Error(`${at} must be an object`);
    assertKnownKeys(chip, new Set(['label', 'state']), at);
    if (!text(PANEL_LIMITS.labelLength)(chip.label)) throw new Error(`${at}.label must be 1-${PANEL_LIMITS.labelLength} characters`);
    if (!oneOf(PANEL_CHIP_STATES)(chip.state)) throw new Error(`${at}.state is not a known state`);
  }
}

function assertEvents(events: unknown, where: string) {
  if (!Array.isArray(events) || events.length > PANEL_LIMITS.events)
    throw new Error(`${where} must be a list of at most ${PANEL_LIMITS.events} events`);
  for (const [index, event] of events.entries()) assertEvent(event, `${where}[${index}]`);
}

function assertSnapshots(snapshots: unknown, observedFrom: number, where: string) {
  if (!Array.isArray(snapshots) || snapshots.length > PANEL_LIMITS.snapshots)
    throw new Error(`${where} must be a list of at most ${PANEL_LIMITS.snapshots} snapshots`);
  let previous = observedFrom;
  for (const [index, snapshot] of snapshots.entries()) {
    const at = `${where}[${index}]`;
    if (!isRecord(snapshot)) throw new Error(`${at} must be an object`);
    assertKnownKeys(snapshot, new Set(['at', 'summary', 'chips']), at);
    // invariant: a snapshot never predates the panel or the snapshot before it, so the state at a time is one lookup.
    if (typeof snapshot.at !== 'number' || !Number.isFinite(snapshot.at) || snapshot.at < previous || snapshot.at > 2 ** 40)
      throw new Error(`${at}.at must be milliseconds from the first event, not before observedFrom or the snapshot before it`);
    previous = snapshot.at;
    if (snapshot.summary !== undefined) assertSummary(snapshot.summary, `${at}.summary`);
    if (snapshot.chips !== undefined) assertChips(snapshot.chips, `${at}.chips`);
  }
}

function assertPanel(value: unknown, where: string) {
  if (!isRecord(value)) throw new Error(`${where} must be an object`);
  assertKnownKeys(value, new Set(['id', 'title', 'observedFrom', 'dropped', 'summary', 'chips', 'snapshots', 'events']), where);
  if (!isPanelId(value.id)) throw new Error(`${where}.id must be a slug of at most ${PANEL_LIMITS.idLength} characters`);
  assertFields(
    value,
    {
      title: [text(PANEL_LIMITS.titleLength), `must be 1-${PANEL_LIMITS.titleLength} characters`],
      dropped: [wholeNumber(0, 2 ** 31), 'must be a whole number'],
    },
    where,
  );
  if (typeof value.title !== 'string') throw new Error(`${where}.title is required`);
  if (
    typeof value.observedFrom !== 'number' ||
    !Number.isFinite(value.observedFrom) ||
    value.observedFrom < 0 ||
    value.observedFrom > 2 ** 40
  )
    throw new Error(`${where}.observedFrom is required: milliseconds from the first event`);
  if (value.summary !== undefined) assertSummary(value.summary, `${where}.summary`);
  if (value.chips !== undefined) assertChips(value.chips, `${where}.chips`);
  if (value.snapshots !== undefined) assertSnapshots(value.snapshots, value.observedFrom, `${where}.snapshots`);
  if (value.events !== undefined) assertEvents(value.events, `${where}.events`);
}

export function assertReplayPanels(value: unknown): asserts value is ReplayPanels {
  assertPlain(value, 'replay.panels');
  if (!isRecord(value)) throw new Error('replay.panels must be an object');
  assertKnownKeys(value, new Set(['version', 'items']), 'replay.panels');
  if (value.version !== 1) throw new Error('replay.panels.version must be 1');
  if (!Array.isArray(value.items) || value.items.length > PANEL_LIMITS.panels)
    throw new Error(`replay.panels.items must be a list of at most ${PANEL_LIMITS.panels} panels`);
  const ids = new Set<unknown>();
  for (const [index, item] of value.items.entries()) {
    assertPanel(item, `replay.panels.items[${index}]`);
    ids.add(isRecord(item) ? item.id : undefined);
  }
  if (ids.size !== value.items.length) throw new Error('replay.panels.items must have unique ids');
  if (new TextEncoder().encode(JSON.stringify(value)).length > PANEL_LIMITS.bytes)
    throw new Error(`replay.panels is larger than ${PANEL_LIMITS.bytes / 1024} KiB`);
}

// why: apps own these values, so keys and values that look like credentials are dropped before they leave the page.
export const SECRET_KEY =
  /^(auth|authorization|cookie|jwt|password|passwd|secret|session|signature|token)$|(token|secret|password|passwd|signature|api[-_.]?key|credential|cookie|jwt|session[-_.]?id|authorization)/i;
const EMAIL = /[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63})+/g;
const OPAQUE_TOKEN = /\b(?:eyJ[\w-]+\.[\w-]+\.[\w-]+|[A-Za-z0-9_-]{32,})\b/g;
const WHOLE_EMAIL = /^\s*[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63})+\s*$/;
const ABSOLUTE_URL = /\b((?:https?|wss?):\/\/[^\s"'`()<>\\?#]*)[?#][^\s"'`()<>\\]*/gi;
const RELATIVE_URL = /(^|\s)(\/[^\s"'`()<>\\?#]*)[?#][^\s"'`()<>\\]*/g;
const REDACTED = '[redacted]';

/** The string with the query and fragment cut off every URL in it (absolute, or a path from the root). */
export const stripUrlQuery = (value: string) => value.replace(ABSOLUTE_URL, '$1').replace(RELATIVE_URL, '$1$2');
/** A value that is nothing but an e-mail address. */
export const isEmailValue = (value: unknown) => typeof value === 'string' && WHOLE_EMAIL.test(value);

export const isSecretKey = (key: string) => SECRET_KEY.test(key);

export function cleanString(value: string, rules: CompiledRedaction, max: number): string {
  const clean = redactText(stripUrlQuery(value).replace(EMAIL, REDACTED).replace(OPAQUE_TOKEN, REDACTED), rules);
  return clean.length > max ? clean.slice(0, max) : clean;
}

/** A cell: an e-mail address on its own becomes null (not captured), other strings are cleaned. */
function cleanScalar(value: PanelScalar, rules: CompiledRedaction): PanelScalar {
  if (typeof value !== 'string') return value;
  return isEmailValue(value) ? null : cleanString(value, rules, PANEL_LIMITS.cellLength);
}

/**
 * Drops secret-like data keys and masks secret-like values in every label, cell and event datum, then applies the
 * host's text rules and JSON key rules. Idempotent. The result still has to pass `assertReplayPanels`.
 */
export function redactReplayPanels(panels: ReplayPanels, redaction?: RedactionRules): ReplayPanels {
  return redactPanelsWith(panels, compileRedaction(redaction));
}

/** `redactReplayPanels` with rules that are already compiled. */
export function redactPanelsWith(panels: ReplayPanels, rules: CompiledRedaction): ReplayPanels {
  const label = (value: string, max: number) => cleanString(value, rules, max);
  const state = <T extends Pick<ReplayPanel, 'summary' | 'chips'>>(value: T): T => ({
    ...value,
    ...(value.summary
      ? {
          summary: {
            ...value.summary,
            columns: value.summary.columns.map((column) => label(column, PANEL_LIMITS.cellLength)),
            rows: value.summary.rows.map((row) => row.map((cell) => cleanScalar(cell, rules))),
          },
        }
      : {}),
    ...(value.chips ? { chips: value.chips.map((chip) => ({ ...chip, label: label(chip.label, PANEL_LIMITS.labelLength) })) } : {}),
  });
  return {
    version: 1,
    items: panels.items.map((panel) => ({
      ...state(panel),
      title: label(panel.title, PANEL_LIMITS.titleLength),
      ...(panel.snapshots ? { snapshots: panel.snapshots.map(state) } : {}),
      ...(panel.events
        ? {
            events: panel.events.map((event) => ({
              ...event,
              label: label(event.label, PANEL_LIMITS.labelLength),
              ...(event.kind ? { kind: label(event.kind, PANEL_LIMITS.kindLength) } : {}),
              ...(event.data
                ? {
                    data: Object.fromEntries(
                      Object.entries(event.data)
                        .filter(([key, item]) => !isSecretKey(key) && !rules.jsonKey(key) && !isEmailValue(item))
                        .map(([key, item]) => [key, cleanScalar(item, rules)]),
                    ),
                  }
                : {}),
            })),
          }
        : {}),
    })),
  };
}
