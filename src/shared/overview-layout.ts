import { type CompiledRedaction } from './redaction.ts';
import { cleanString } from './panels.ts';
import { assertKnownKeys, isRecord, oneOf, wholeNumber } from './validate.ts';
import { assertText, isTime, OVERVIEW_TABS, type OverviewResult, type OverviewTab } from './overview-blocks.ts';

/**
 * Overview layout (version 2): a designed page with named, typed slots. The author (an agent, a person or the CLI) picks a
 * layout and fills slots with data; the viewer owns every pixel. An empty slot falls back to a default built from the
 * session's own facts, so a layout with no slots at all still reads well.
 *
 * Playback is an input, not a script: any card, moment, metric or data block can carry a `when` (time window, step,
 * playing, side) and the renderer evaluates it against each column's own clock. Counters and charts read a named series
 * at the playhead. Clicks run one of three wired actions: `seek`, `open` (tab + filter + time) or `note` (add at playhead).
 */

export const OVERVIEW_LAYOUTS = ['review', 'story'] as const;
export type OverviewLayoutName = (typeof OVERVIEW_LAYOUTS)[number];

export const OVERVIEW_SERIES = [
  'network.requests',
  'network.failed',
  'console.entries',
  'steps',
  'perf.fps',
  'perf.interactions',
  'perf.layoutShift',
] as const;
export type OverviewSeriesName = (typeof OVERVIEW_SERIES)[number];
export const OVERVIEW_AGGS = ['count', 'rate', 'latest'] as const;
export type OverviewAgg = (typeof OVERVIEW_AGGS)[number];
export type OverviewSide = 'left' | 'right';
export type OverviewAuthor = 'agent' | 'human' | 'cli';

/** A point on the replay's clock: milliseconds, or the start of a step by index. */
export interface OverviewAnchor {
  at?: number;
  step?: number;
}

/** Shows (or lights) its block only while every set field holds for the column's playhead. */
export interface OverviewWhen {
  from?: number;
  until?: number;
  /** True while this step index is the current step. */
  step?: number;
  playing?: boolean;
  /** Only in this column of a side-by-side view; a single recording counts as `left`. */
  side?: OverviewSide;
}

/** One of three wired actions. No URLs, no code: every action stays inside the viewer. */
export type OverviewAction =
  | ({ do: 'seek' } & OverviewAnchor)
  | ({ do: 'open'; tab: OverviewTab; filter?: string } & OverviewAnchor)
  | { do: 'note' };

/** A named series with an optional row filter and how to fold it at the playhead. */
export interface OverviewSeriesQuery {
  series: OverviewSeriesName;
  /** Plain substring and exact matches; no patterns. */
  filter?: { method?: string; url?: string; status?: number; level?: string; text?: string };
  agg?: OverviewAgg;
}

export interface LayoutVerdict {
  id: string;
  result: OverviewResult;
  title: string;
  summary?: string;
}

export interface LayoutHero extends OverviewAnchor {
  id: string;
  title: string;
  caption?: string;
  /** `timeline`: the still follows the latest timeline moment the playhead has reached. */
  bind?: 'timeline';
}

export interface LayoutCard extends OverviewAnchor {
  id: string;
  title: string;
  why?: string;
  tab: OverviewTab;
  filter?: string;
  when?: OverviewWhen;
}

export interface LayoutMetric {
  id: string;
  label: string;
  /** A fixed value (`+38 ms`) or a live series read at the playhead. */
  value?: string;
  query?: OverviewSeriesQuery;
  good?: 'zero' | 'nonzero';
  when?: OverviewWhen;
}

export interface LayoutMoment extends OverviewAnchor {
  id: string;
  title: string;
  note?: string;
  tone?: 'danger' | 'warn' | 'good';
  by?: OverviewAuthor;
  when?: OverviewWhen;
}

export type LayoutDataBlock =
  | { id: string; kind: 'chart'; title: string; query: OverviewSeriesQuery; when?: OverviewWhen }
  | { id: string; kind: 'counter'; label: string; query: OverviewSeriesQuery; good?: 'zero' | 'nonzero'; when?: OverviewWhen }
  | { id: string; kind: 'tracks'; title?: string; tracks: OverviewSeriesQuery[]; when?: OverviewWhen };

export interface OverviewLayoutSlots {
  verdict?: LayoutVerdict;
  hero?: LayoutHero;
  /** Exactly three when set. */
  lookHere?: LayoutCard[];
  changes?: { id: string; metrics: LayoutMetric[] };
  timeline?: { id: string; moments: LayoutMoment[] };
  data?: LayoutDataBlock[];
}

export interface OverviewLayoutSpec {
  version: 2;
  layout: OverviewLayoutName;
  /** Set by the server on every write; a write naming a stale revision is refused (409). */
  revision?: number;
  /** Block ids a person edited; agent patches to them are refused unless forced. */
  pinned?: string[];
  slots: OverviewLayoutSlots;
}

export const OVERVIEW_LAYOUT_LIMITS = {
  id: 40,
  title: 80,
  label: 40,
  text: 240,
  filter: 120,
  metrics: 4,
  moments: 40,
  data: 4,
  tracks: 4,
  pinned: 64,
  bytes: 48 * 1024,
} as const;

const ID = /^[a-z0-9][a-z0-9-]*$/;
const LEVELS = ['error', 'warn', 'info', 'log', 'debug'];
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
const L = OVERVIEW_LAYOUT_LIMITS;

function optional(value: unknown, where: string, max: number) {
  if (value !== undefined) assertText(value, where, max);
}

type Rule = readonly [check: (value: unknown) => boolean, message: string];

function assertOne(record: Record<string, unknown>, key: string, where: string, [check, message]: Rule) {
  if (record[key] !== undefined && !check(record[key])) throw new Error(`${where}.${key} ${message}`);
}

function assertAnchor(record: Record<string, unknown>, where: string) {
  assertOne(record, 'at', where, [isTime, 'must be milliseconds on the replay clock']);
  assertOne(record, 'step', where, [wholeNumber(0, 9999), 'must be a step index']);
}

function assertWhen(value: unknown, where: string) {
  if (value === undefined) return;
  if (!isRecord(value)) throw new Error(`${where} must be an object`);
  assertKnownKeys(value, new Set(['from', 'until', 'step', 'playing', 'side']), where);
  assertOne(value, 'from', where, [isTime, 'must be milliseconds']);
  assertOne(value, 'until', where, [isTime, 'must be milliseconds']);
  assertOne(value, 'step', where, [wholeNumber(0, 9999), 'must be a step index']);
  assertOne(value, 'playing', where, [(item) => typeof item === 'boolean', 'must be true or false']);
  assertOne(value, 'side', where, [oneOf(['left', 'right']), 'must be left or right']);
}

function assertQuery(value: unknown, where: string) {
  if (!isRecord(value)) throw new Error(`${where} must be an object`);
  assertKnownKeys(value, new Set(['series', 'filter', 'agg']), where);
  if (!oneOf(OVERVIEW_SERIES)(value.series)) throw new Error(`${where}.series must be ${OVERVIEW_SERIES.join(', ')}`);
  assertOne(value, 'agg', where, [oneOf(OVERVIEW_AGGS), `must be ${OVERVIEW_AGGS.join(', ')}`]);
  if (value.filter === undefined) return;
  const filter = value.filter;
  if (!isRecord(filter)) throw new Error(`${where}.filter must be an object`);
  assertKnownKeys(filter, new Set(['method', 'url', 'status', 'level', 'text']), `${where}.filter`);
  assertOne(filter, 'method', `${where}.filter`, [oneOf(METHODS), `must be ${METHODS.join(', ')}`]);
  assertOne(filter, 'status', `${where}.filter`, [wholeNumber(100, 599), 'must be an HTTP status']);
  assertOne(filter, 'level', `${where}.filter`, [oneOf(LEVELS), `must be ${LEVELS.join(', ')}`]);
  optional(filter.url, `${where}.filter.url`, L.filter);
  optional(filter.text, `${where}.filter.text`, L.filter);
}

function assertBlock(value: unknown, where: string, keys: string[], ids: Set<string>): asserts value is Record<string, unknown> {
  if (!isRecord(value)) throw new Error(`${where} must be an object`);
  assertKnownKeys(value, new Set(['id', ...keys]), where);
  if (typeof value.id !== 'string' || !ID.test(value.id) || value.id.length > L.id)
    throw new Error(`${where}.id must be up to ${L.id} lowercase letters, digits and dashes`);
  if (ids.has(value.id)) throw new Error(`${where}.id "${value.id}" is used twice`);
  ids.add(value.id);
}

function assertList(value: unknown, where: string, min: number, max: number): asserts value is unknown[] {
  if (!Array.isArray(value) || value.length < min || value.length > max)
    throw new Error(min === max ? `${where} must list exactly ${max}` : `${where} must list ${min} to ${max}`);
}

const TONES = ['danger', 'warn', 'good'];
const GOOD = ['zero', 'nonzero'];

function assertVerdictSlot(slots: Record<string, unknown>, where: string, ids: Set<string>) {
  if (slots.verdict === undefined) return;
  const at = `${where}.verdict`;
  assertBlock(slots.verdict, at, ['result', 'title', 'summary'], ids);
  if (!oneOf(['pass', 'fail', 'partial'])(slots.verdict.result)) throw new Error(`${at}.result must be pass, fail or partial`);
  assertText(slots.verdict.title, `${at}.title`, L.title);
  optional(slots.verdict.summary, `${at}.summary`, L.text);
}

function assertHeroSlot(slots: Record<string, unknown>, where: string, ids: Set<string>) {
  if (slots.hero === undefined) return;
  const at = `${where}.hero`;
  assertBlock(slots.hero, at, ['title', 'caption', 'at', 'step', 'bind'], ids);
  assertText(slots.hero.title, `${at}.title`, L.title);
  optional(slots.hero.caption, `${at}.caption`, L.text);
  assertAnchor(slots.hero, at);
  assertOne(slots.hero, 'bind', at, [oneOf(['timeline']), 'must be timeline']);
}

function assertLookHereSlot(slots: Record<string, unknown>, where: string, ids: Set<string>) {
  if (slots.lookHere === undefined) return;
  assertList(slots.lookHere, `${where}.lookHere`, 3, 3);
  for (const [index, card] of slots.lookHere.entries()) {
    const at = `${where}.lookHere[${index}]`;
    assertBlock(card, at, ['title', 'why', 'tab', 'filter', 'at', 'step', 'when'], ids);
    assertText(card.title, `${at}.title`, L.title);
    optional(card.why, `${at}.why`, L.text);
    if (!oneOf(OVERVIEW_TABS)(card.tab)) throw new Error(`${at}.tab must be ${OVERVIEW_TABS.join(', ')}`);
    optional(card.filter, `${at}.filter`, L.filter);
    assertAnchor(card, at);
    assertWhen(card.when, `${at}.when`);
  }
}

function assertChangesSlot(slots: Record<string, unknown>, where: string, ids: Set<string>) {
  if (slots.changes === undefined) return;
  const at = `${where}.changes`;
  assertBlock(slots.changes, at, ['metrics'], ids);
  assertList(slots.changes.metrics, `${at}.metrics`, 1, L.metrics);
  for (const [index, metric] of slots.changes.metrics.entries()) {
    const here = `${at}.metrics[${index}]`;
    assertBlock(metric, here, ['label', 'value', 'query', 'good', 'when'], ids);
    assertText(metric.label, `${here}.label`, L.label);
    optional(metric.value, `${here}.value`, L.label);
    if ((metric.value === undefined) === (metric.query === undefined)) throw new Error(`${here} needs exactly one of value or query`);
    if (metric.query !== undefined) assertQuery(metric.query, `${here}.query`);
    assertOne(metric, 'good', here, [oneOf(GOOD), 'must be zero or nonzero']);
    assertWhen(metric.when, `${here}.when`);
  }
}

function assertTimelineSlot(slots: Record<string, unknown>, where: string, ids: Set<string>) {
  if (slots.timeline === undefined) return;
  const at = `${where}.timeline`;
  assertBlock(slots.timeline, at, ['moments'], ids);
  assertList(slots.timeline.moments, `${at}.moments`, 0, L.moments);
  for (const [index, moment] of slots.timeline.moments.entries()) {
    const here = `${at}.moments[${index}]`;
    assertBlock(moment, here, ['title', 'note', 'tone', 'by', 'at', 'step', 'when'], ids);
    assertText(moment.title, `${here}.title`, L.title);
    optional(moment.note, `${here}.note`, L.text);
    assertOne(moment, 'tone', here, [oneOf(TONES), 'must be danger, warn or good']);
    assertOne(moment, 'by', here, [oneOf(['agent', 'human', 'cli']), 'must be agent, human or cli']);
    if (moment.at === undefined && moment.step === undefined) throw new Error(`${here} needs at or step`);
    assertAnchor(moment, here);
    assertWhen(moment.when, `${here}.when`);
  }
}

function assertDataSlot(slots: Record<string, unknown>, where: string, ids: Set<string>) {
  if (slots.data === undefined) return;
  assertList(slots.data, `${where}.data`, 0, L.data);
  for (const [index, block] of slots.data.entries()) assertData(block, `${where}.data[${index}]`, ids);
}

function assertSlots(slots: Record<string, unknown>, where: string, ids: Set<string>) {
  assertKnownKeys(slots, new Set(['verdict', 'hero', 'lookHere', 'changes', 'timeline', 'data']), where);
  assertVerdictSlot(slots, where, ids);
  assertHeroSlot(slots, where, ids);
  assertLookHereSlot(slots, where, ids);
  assertChangesSlot(slots, where, ids);
  assertTimelineSlot(slots, where, ids);
  assertDataSlot(slots, where, ids);
}

function assertData(block: unknown, at: string, ids: Set<string>) {
  if (!isRecord(block)) throw new Error(`${at} must be an object`);
  if (block.kind === 'chart') {
    assertBlock(block, at, ['kind', 'title', 'query', 'when'], ids);
    assertText(block.title, `${at}.title`, L.title);
    assertQuery(block.query, `${at}.query`);
  } else if (block.kind === 'counter') {
    assertBlock(block, at, ['kind', 'label', 'query', 'good', 'when'], ids);
    assertText(block.label, `${at}.label`, L.label);
    assertQuery(block.query, `${at}.query`);
    assertOne(block, 'good', at, [oneOf(GOOD), 'must be zero or nonzero']);
  } else if (block.kind === 'tracks') {
    assertBlock(block, at, ['kind', 'title', 'tracks', 'when'], ids);
    optional(block.title, `${at}.title`, L.title);
    assertList(block.tracks, `${at}.tracks`, 1, L.tracks);
    for (const [index, track] of block.tracks.entries()) assertQuery(track, `${at}.tracks[${index}]`);
  } else throw new Error(`${at}.kind must be chart, counter or tracks`);
  assertWhen(block.when, `${at}.when`);
}

export function assertOverviewLayout(value: unknown, name = 'overview'): asserts value is OverviewLayoutSpec {
  if (!isRecord(value)) throw new Error(`${name} must be an object`);
  assertKnownKeys(value, new Set(['version', 'layout', 'revision', 'pinned', 'slots']), name);
  if (value.version !== 2) throw new Error(`${name}.version must be 2`);
  if (!oneOf(OVERVIEW_LAYOUTS)(value.layout)) throw new Error(`${name}.layout must be ${OVERVIEW_LAYOUTS.join(' or ')}`);
  assertOne(value, 'revision', name, [wholeNumber(0, Number.MAX_SAFE_INTEGER), 'must be a whole number']);
  if (value.pinned !== undefined) {
    assertList(value.pinned, `${name}.pinned`, 0, L.pinned);
    if (!value.pinned.every((id) => typeof id === 'string' && ID.test(id))) throw new Error(`${name}.pinned must list block ids`);
  }
  if (!isRecord(value.slots)) throw new Error(`${name}.slots must be an object`);
  assertSlots(value.slots, `${name}.slots`, new Set());
  if (new TextEncoder().encode(JSON.stringify(value)).length > L.bytes) throw new Error(`${name} is larger than ${L.bytes / 1024} KiB`);
}

/** The layout with its human text cleaned. Ids, series names, tabs and numbers stay as written. */
export function redactOverviewLayoutWith(spec: OverviewLayoutSpec, rules: CompiledRedaction): OverviewLayoutSpec {
  const clean = (text: string, max: number) => cleanString(text, rules, max);
  const maybe = (key: string, text: string | undefined, max: number): Record<string, string> =>
    text === undefined ? {} : { [key]: clean(text, max) };
  const query = (item: OverviewSeriesQuery): OverviewSeriesQuery =>
    item.filter?.url || item.filter?.text
      ? { ...item, filter: { ...item.filter, ...maybe('url', item.filter.url, L.filter), ...maybe('text', item.filter.text, L.filter) } }
      : item;
  const { verdict, hero, lookHere, changes, timeline, data } = spec.slots;
  const slots: OverviewLayoutSlots = {
    ...(verdict && { verdict: { ...verdict, title: clean(verdict.title, L.title), ...maybe('summary', verdict.summary, L.text) } }),
    ...(hero && { hero: { ...hero, title: clean(hero.title, L.title), ...maybe('caption', hero.caption, L.text) } }),
    ...(lookHere && {
      lookHere: lookHere.map((card) => ({
        ...card,
        title: clean(card.title, L.title),
        ...maybe('why', card.why, L.text),
        ...maybe('filter', card.filter, L.filter),
      })),
    }),
    ...(changes && {
      changes: {
        ...changes,
        metrics: changes.metrics.map((metric) => ({
          ...metric,
          label: clean(metric.label, L.label),
          ...maybe('value', metric.value, L.label),
          ...(metric.query && { query: query(metric.query) }),
        })),
      },
    }),
    ...(timeline && {
      timeline: {
        ...timeline,
        moments: timeline.moments.map((moment) => ({
          ...moment,
          title: clean(moment.title, L.title),
          ...maybe('note', moment.note, L.text),
        })),
      },
    }),
    ...(data && {
      data: data.map((block): LayoutDataBlock => {
        if (block.kind === 'chart') return { ...block, title: clean(block.title, L.title), query: query(block.query) };
        if (block.kind === 'counter') return { ...block, label: clean(block.label, L.label), query: query(block.query) };
        return { ...block, ...maybe('title', block.title, L.title), tracks: block.tracks.map(query) };
      }),
    }),
  };
  return { ...spec, slots };
}

/** Every block id in the layout, for patching by id. */
export function layoutBlockIds(spec: OverviewLayoutSpec): string[] {
  const { verdict, hero, lookHere, changes, timeline, data } = spec.slots;
  return [
    verdict?.id,
    hero?.id,
    ...(lookHere ?? []).map((card) => card.id),
    changes?.id,
    ...(changes?.metrics ?? []).map((metric) => metric.id),
    timeline?.id,
    ...(timeline?.moments ?? []).map((moment) => moment.id),
    ...(data ?? []).map((block) => block.id),
  ].filter((id): id is string => id !== undefined);
}
