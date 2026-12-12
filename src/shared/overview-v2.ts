import type { CompiledRedaction } from './redaction.ts';
import { cleanString } from './panels.ts';
import { assertKnownKeys, isRecord, oneOf } from './validate.ts';
import { assertText, isTime, OVERVIEW_TABS } from './overview-blocks.ts';
import { SERIES_IDS, assertSeriesFilter, type SeriesFilter, type SeriesId } from './overview-series.ts';

export * from './overview-series.ts';

/**
 * Overview v2, "editable blocks": an ordered list of typed blocks with stable ids that an agent posts and a person edits.
 *
 * Playback is an input, never code: a block reads the playhead through three declarative hooks only.
 * - `when` shows a block inside a time or step window (`{ from, to }` in ms, or `{ step }` by step title or index).
 * - `live` picks how a block marks the playhead: `current` highlights it while the playhead is inside it, `tick` ticks it
 *   once passed, `none` leaves it still. Charts, counters and tracks always take the playhead as their x or their value.
 * - Text may carry three tokens, filled from playback: `{step}` (the current step's title), `{time}` (the clock) and
 *   `{count}` (a counter block's value). Nothing else is interpolated and nothing is evaluated.
 *
 * Actions are the only way a block changes the viewer: `seek` (to `at` or a step), `open` (an inspector tab, filtered),
 * `compare` (open compare at `at`) and `note` (add a note at the playhead). Links outside the app are never rendered.
 */

export type BlockWriter = 'agent' | 'human';
export type BlockTone = 'pass' | 'fail' | 'warn' | 'info';
export type BlockSide = 'base' | 'head';

export interface BlockWhen {
  from?: number;
  to?: number;
  /** A step title (exact) or index; the block shows while that step is current. */
  step?: string | number;
}

export type BlockAction =
  | { do: 'seek'; at?: number; step?: string | number }
  | { do: 'open'; tab: (typeof OVERVIEW_TABS)[number]; filter?: SeriesFilter }
  | { do: 'compare'; at?: number }
  | { do: 'note' };

interface BlockBase {
  /** Stable across writes: patches and pins address it. `[a-z0-9-]`, at most 40 characters. */
  id: string;
  /** Who wrote the block last. A human edit sets `human` and pins it. */
  by?: BlockWriter;
  /** An agent re-run never replaces or patches a pinned block (unless it forces). */
  pinned?: boolean;
  hidden?: boolean;
  when?: BlockWhen;
  live?: 'current' | 'tick' | 'none';
  /** In a compare view, the block shows only in that side's column; absent, in every column. */
  side?: BlockSide;
}

export type BlockV2 = BlockBase &
  (
    | { type: 'verdict'; tone: BlockTone; title: string; text?: string }
    | { type: 'callout'; tone: BlockTone; title: string; text?: string; action?: BlockAction }
    | { type: 'moment'; at: number; title: string; text?: string; action?: BlockAction }
    | { type: 'frames'; from: number; to: number; count?: number; title?: string }
    | { type: 'diff'; at: number; title: string; text?: string }
    | { type: 'steps'; title?: string; from?: number; to?: number }
    | { type: 'note'; text: string; at?: number }
    | { type: 'chart'; title: string; series: SeriesId; filter?: SeriesFilter; agg: 'rate' | 'count' | 'value'; unit?: string }
    | {
        type: 'counter';
        label: string;
        series: SeriesId;
        filter?: SeriesFilter;
        agg: 'count' | 'latest' | 'rate';
        good?: 'zero' | 'nonzero';
        action?: BlockAction;
      }
    | { type: 'track'; title?: string; series: SeriesId[] }
  );

export type BlockType = BlockV2['type'];

export interface OverviewSpecV2 {
  version: 2;
  /** The sidecar's revision; writes send `ifRev` and a stale one is answered 409. */
  rev?: number;
  blocks: BlockV2[];
}

export const OVERVIEW_V2_LIMITS = { blocks: 40, id: 40, title: 80, text: 280, label: 40, bytes: 48 * 1024, frames: 6, track: 5 } as const;
export const BLOCK_TYPES_V2 = ['verdict', 'callout', 'moment', 'frames', 'diff', 'steps', 'note', 'chart', 'counter', 'track'] as const;
const BLOCK_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const TONES = ['pass', 'fail', 'warn', 'info'] as const;
const BASE_KEYS = ['type', 'id', 'by', 'pinned', 'hidden', 'when', 'live', 'side'];

const KEYS: Record<BlockType, readonly string[]> = {
  verdict: ['tone', 'title', 'text'],
  callout: ['tone', 'title', 'text', 'action'],
  moment: ['at', 'title', 'text', 'action'],
  frames: ['from', 'to', 'count', 'title'],
  diff: ['at', 'title', 'text'],
  steps: ['title', 'from', 'to'],
  note: ['text', 'at'],
  chart: ['title', 'series', 'filter', 'agg', 'unit'],
  counter: ['label', 'series', 'filter', 'agg', 'good', 'action'],
  track: ['title', 'series'],
};

function assertTime(value: unknown, where: string, optional = true) {
  if (value === undefined && optional) return;
  if (!isTime(value)) throw new Error(`${where} must be milliseconds from the first event`);
}

function assertWhen(value: unknown, where: string) {
  if (!isRecord(value)) throw new Error(`${where} must be an object`);
  assertKnownKeys(value, new Set(['from', 'to', 'step']), where);
  assertTime(value.from, `${where}.from`);
  assertTime(value.to, `${where}.to`);
  if (value.step !== undefined && typeof value.step !== 'number') assertText(value.step, `${where}.step`, OVERVIEW_V2_LIMITS.title);
}

function assertAction(value: unknown, where: string) {
  if (!isRecord(value)) throw new Error(`${where} must be an object`);
  if (value.do === 'seek') {
    assertKnownKeys(value, new Set(['do', 'at', 'step']), where);
    assertTime(value.at, `${where}.at`);
    if (value.step !== undefined && typeof value.step !== 'number') assertText(value.step, `${where}.step`, OVERVIEW_V2_LIMITS.title);
  } else if (value.do === 'open') {
    assertKnownKeys(value, new Set(['do', 'tab', 'filter']), where);
    if (!oneOf(OVERVIEW_TABS)(value.tab)) throw new Error(`${where}.tab must be ${OVERVIEW_TABS.join(', ')}`);
    if (value.filter !== undefined) assertSeriesFilter(value.filter, `${where}.filter`);
  } else if (value.do === 'compare') {
    assertKnownKeys(value, new Set(['do', 'at']), where);
    assertTime(value.at, `${where}.at`);
  } else if (value.do === 'note') assertKnownKeys(value, new Set(['do']), where);
  else throw new Error(`${where}.do must be seek, open, compare or note`);
}

function assertSeries(value: unknown, where: string) {
  if (!oneOf(SERIES_IDS)(value)) throw new Error(`${where} must be one of ${SERIES_IDS.join(', ')}`);
}

const TEXT_FIELDS: Record<string, number> = {
  title: OVERVIEW_V2_LIMITS.title,
  text: OVERVIEW_V2_LIMITS.text,
  label: OVERVIEW_V2_LIMITS.label,
  unit: 12,
};

function assertBlockV2(value: unknown, where: string): asserts value is BlockV2 {
  if (!isRecord(value)) throw new Error(`${where} must be an object`);
  if (!oneOf(BLOCK_TYPES_V2)(value.type)) throw new Error(`${where}.type must be ${BLOCK_TYPES_V2.join(', ')}`);
  assertKnownKeys(value, new Set([...BASE_KEYS, ...KEYS[value.type]]), where);
  if (typeof value.id !== 'string' || !BLOCK_ID.test(value.id)) throw new Error(`${where}.id must be [a-z0-9-], at most 40 characters`);
  if (value.by !== undefined && !oneOf(['agent', 'human'])(value.by)) throw new Error(`${where}.by must be agent or human`);
  for (const flag of ['pinned', 'hidden'] as const)
    if (value[flag] !== undefined && typeof value[flag] !== 'boolean') throw new Error(`${where}.${flag} must be true or false`);
  if (value.when !== undefined) assertWhen(value.when, `${where}.when`);
  if (value.live !== undefined && !oneOf(['current', 'tick', 'none'])(value.live))
    throw new Error(`${where}.live must be current, tick or none`);
  if (value.side !== undefined && !oneOf(['base', 'head'])(value.side)) throw new Error(`${where}.side must be base or head`);
  for (const [field, max] of Object.entries(TEXT_FIELDS))
    if (KEYS[value.type].includes(field) && value[field] !== undefined) assertText(value[field], `${where}.${field}`, max);
  if ((value.type === 'verdict' || value.type === 'callout') && !oneOf(TONES)(value.tone))
    throw new Error(`${where}.tone must be ${TONES.join(', ')}`);
  for (const field of ['at', 'from', 'to'] as const)
    if (KEYS[value.type].includes(field)) assertTime(value[field], `${where}.${field}`, !['moment', 'diff', 'frames'].includes(value.type));
  if (value.type === 'note' && typeof value.text !== 'string') throw new Error(`${where}.text is required`);
  if (['verdict', 'callout', 'moment', 'diff', 'chart'].includes(value.type) && typeof value.title !== 'string')
    throw new Error(`${where}.title is required`);
  if (
    value.type === 'frames' &&
    value.count !== undefined &&
    !(Number.isInteger(value.count) && Number(value.count) >= 2 && Number(value.count) <= OVERVIEW_V2_LIMITS.frames)
  )
    throw new Error(`${where}.count must be 2 to ${OVERVIEW_V2_LIMITS.frames}`);
  if (value.action !== undefined) assertAction(value.action, `${where}.action`);
  if (value.type === 'chart' || value.type === 'counter') {
    assertSeries(value.series, `${where}.series`);
    if (value.filter !== undefined) assertSeriesFilter(value.filter, `${where}.filter`);
    const aggs = value.type === 'chart' ? ['rate', 'count', 'value'] : ['count', 'latest', 'rate'];
    if (!oneOf(aggs)(value.agg)) throw new Error(`${where}.agg must be ${aggs.join(', ')}`);
    if (value.type === 'counter' && typeof value.label !== 'string') throw new Error(`${where}.label is required`);
    if (value.good !== undefined && !oneOf(['zero', 'nonzero'])(value.good)) throw new Error(`${where}.good must be zero or nonzero`);
  }
  if (value.type === 'track') {
    if (!Array.isArray(value.series) || !value.series.length || value.series.length > OVERVIEW_V2_LIMITS.track)
      throw new Error(`${where}.series must list 1 to ${OVERVIEW_V2_LIMITS.track} series`);
    for (const [index, series] of value.series.entries()) assertSeries(series, `${where}.series[${index}]`);
  }
}

export function assertOverviewV2(value: unknown, name = 'overview'): asserts value is OverviewSpecV2 {
  if (!isRecord(value)) throw new Error(`${name} must be an object`);
  assertKnownKeys(value, new Set(['version', 'rev', 'blocks']), name);
  if (value.version !== 2) throw new Error(`${name}.version must be 2`);
  if (value.rev !== undefined && !(Number.isInteger(value.rev) && Number(value.rev) >= 0))
    throw new Error(`${name}.rev must be a whole number`);
  if (!Array.isArray(value.blocks) || value.blocks.length > OVERVIEW_V2_LIMITS.blocks)
    throw new Error(`${name}.blocks must list at most ${OVERVIEW_V2_LIMITS.blocks} blocks`);
  const ids = new Set<string>();
  for (const [index, block] of value.blocks.entries()) {
    assertBlockV2(block, `${name}.blocks[${index}]`);
    if (ids.has(block.id)) throw new Error(`${name}.blocks[${index}].id "${block.id}" is used twice`);
    ids.add(block.id);
  }
  if (new TextEncoder().encode(JSON.stringify(value)).length > OVERVIEW_V2_LIMITS.bytes)
    throw new Error(`${name} is larger than ${OVERVIEW_V2_LIMITS.bytes / 1024} KiB`);
}

export function assertBlock(value: unknown, where = 'block'): asserts value is BlockV2 {
  assertBlockV2(value, where);
}

/** The spec with its human text cleaned (URL queries, e-mail addresses, opaque tokens, host rules); ids and series stay. */
export function redactOverviewV2(spec: OverviewSpecV2, rules: CompiledRedaction): OverviewSpecV2 {
  return { ...spec, blocks: spec.blocks.map((block) => redactBlock(block, rules)) };
}

export function redactBlock(block: BlockV2, rules: CompiledRedaction): BlockV2 {
  const next: Record<string, unknown> = { ...block };
  for (const [field, max] of Object.entries(TEXT_FIELDS))
    if (typeof next[field] === 'string') next[field] = cleanString(String(next[field]), rules, max);
  return next as BlockV2;
}
