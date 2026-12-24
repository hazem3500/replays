import { type CompiledRedaction, compileRedaction, type RedactionRules } from './redaction.ts';
import { cleanString } from './panels.ts';
import { focusPattern, networkMatcher } from './run-focus.ts';
import { assertKnownKeys, isRecord, oneOf, wholeNumber } from './validate.ts';
import {
  assertText,
  GUIDE_BLOCK_CHECKS,
  isTime,
  type OverviewBetter,
  type OverviewGuideBlock,
  redactGuideBlock,
} from './overview-blocks.ts';
import { assertOverviewLayout, type OverviewLayoutSpec, redactOverviewLayoutWith } from './overview-layout.ts';

export type * from './overview-blocks.ts';
export type * from './overview-layout.ts';
export {
  assertOverviewLayout,
  layoutBlockIds,
  OVERVIEW_AGGS,
  OVERVIEW_LAYOUT_LIMITS,
  OVERVIEW_LAYOUTS,
  OVERVIEW_SERIES,
  redactOverviewLayoutWith,
} from './overview-layout.ts';

/**
 * Overview spec: the story a replay's Overview tab tells, as data an agent or author attaches to a recording or a suite
 * run. A small fixed vocabulary of blocks, no code: a `verdict`, a `scorecard`, a `guide` checklist and `scenarios` lead the
 * tab; `stat`, `beats` and `note` follow and stay in step with the playhead. A `stat` marked `headline` is the number the
 * verdict is about. The tab is always there: a recording with no spec shows the default layout.
 *
 * A count names what to tally with a focus-style matcher: `steps`, `network:[METHOD ]pattern` (`network:failed` for failed
 * requests, `network:*` for all) or `console:pattern` (a bare level, `error`, `warn`, `info`, `log` or `debug`, matches the level).
 */

export type OverviewTone = 'danger';

export interface OverviewChip {
  /** A matcher; the chip shows when it matches at least once inside the beat's span. */
  match: string;
  /** Text with `#` standing for the count (`# requests`); defaults to the count and the matcher. */
  label?: string;
  tone?: OverviewTone;
}

export interface OverviewBeatSpec {
  /** Milliseconds on the replay's clock; absent, the beat starts where its step does. */
  at?: number;
  /** Index into the recording's steps. */
  step?: number;
  title: string;
  note?: string;
  chips?: OverviewChip[];
}

export type OverviewBlock =
  | {
      type: 'stat';
      label: string;
      /** What to count up to the playhead. */
      count: string;
      /** The tone the number takes: `zero` is good at 0 and flagged above it, `nonzero` the other way round. */
      good?: 'zero' | 'nonzero';
      /** Count only what happens at or after this many milliseconds on the replay's clock. */
      from?: number;
      /** Count only what happens at or after this recorded step (an index into the recording's steps). */
      fromStep?: number;
      /** The number the verdict is about: the Overview draws it large, on one time axis for every compared recording. */
      headline?: boolean;
      /** Which way is an improvement when recordings are compared. */
      better?: OverviewBetter;
    }
  | { type: 'beats'; beats: OverviewBeatSpec[] }
  | {
      type: 'note';
      text: string;
      /** The note shows once the playhead reaches this many milliseconds. */
      from?: number;
    }
  | OverviewGuideBlock;

export interface OverviewSpecV1 {
  version: 1;
  blocks: OverviewBlock[];
}

/** invariant: version 1 keeps rendering as before; version 2 is the slot layout in overview-layout.ts. */
export type OverviewSpec = OverviewSpecV1 | OverviewLayoutSpec;

export const OVERVIEW_LIMITS = {
  blocks: 12,
  beats: 60,
  chips: 4,
  label: 40,
  title: 80,
  text: 240,
  match: 200,
  bytes: 32 * 1024,
} as const;

export const OVERVIEW_BLOCK_TYPES = ['verdict', 'scorecard', 'guide', 'scenarios', 'stat', 'beats', 'note'] as const;
const LEVELS = new Set(['error', 'warn', 'info', 'log', 'debug']);

/** A parsed matcher: what to look at and the row test. */
export type OverviewSource =
  | { kind: 'steps' }
  | { kind: 'network'; test: (request: { method: string; url: string; failed: boolean }) => boolean }
  | { kind: 'console'; test: (entry: { level: string; message: string }) => boolean };

/** `steps`, `network:...` or `console:...` as a source; throws with the expected shape otherwise. */
export function parseOverviewMatch(match: string): OverviewSource {
  const text = match.trim();
  if (text === 'steps') return { kind: 'steps' };
  const colon = text.indexOf(':');
  const kind = text.slice(0, colon).trim().toLowerCase();
  const pattern = text.slice(colon + 1).trim();
  if (colon === -1 || !pattern || (kind !== 'network' && kind !== 'console'))
    throw new Error(`"${match}" must be steps, network:<pattern> or console:<pattern>`);
  if (kind === 'network') {
    if (pattern.toLowerCase() === 'failed') return { kind, test: (request) => request.failed };
    const test = networkMatcher(pattern);
    return { kind, test };
  }
  const level = pattern.toLowerCase();
  if (LEVELS.has(level)) return { kind, test: (entry) => entry.level === level };
  const test = focusPattern(pattern);
  return { kind, test: (entry) => test(entry.message) };
}

function assertMatch(value: unknown, where: string) {
  assertText(value, where, OVERVIEW_LIMITS.match);
  try {
    parseOverviewMatch(value);
  } catch (error) {
    throw new Error(`${where}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}

function assertChip(value: unknown, where: string) {
  if (!isRecord(value)) throw new Error(`${where} must be an object`);
  assertKnownKeys(value, new Set(['match', 'label', 'tone']), where);
  assertMatch(value.match, `${where}.match`);
  if (value.label !== undefined) assertText(value.label, `${where}.label`, OVERVIEW_LIMITS.label);
  if (value.tone !== undefined && !oneOf(['danger'])(value.tone)) throw new Error(`${where}.tone must be danger`);
}

function assertBeatPlace(value: Record<string, unknown>, where: string) {
  if (value.at === undefined && value.step === undefined) throw new Error(`${where} needs an at time or a step index`);
  if (value.at !== undefined && !isTime(value.at)) throw new Error(`${where}.at must be milliseconds from the first event`);
  if (value.step !== undefined && !wholeNumber(0, 100_000)(value.step)) throw new Error(`${where}.step must be a step index`);
}

function assertChips(value: unknown, where: string) {
  if (!Array.isArray(value) || value.length > OVERVIEW_LIMITS.chips)
    throw new Error(`${where} must list at most ${OVERVIEW_LIMITS.chips} chips`);
  for (const [index, chip] of value.entries()) assertChip(chip, `${where}[${index}]`);
}

function assertBeat(value: unknown, where: string) {
  if (!isRecord(value)) throw new Error(`${where} must be an object`);
  assertKnownKeys(value, new Set(['at', 'step', 'title', 'note', 'chips']), where);
  assertText(value.title, `${where}.title`, OVERVIEW_LIMITS.title);
  if (value.note !== undefined) assertText(value.note, `${where}.note`, OVERVIEW_LIMITS.text);
  assertBeatPlace(value, where);
  if (value.chips !== undefined) assertChips(value.chips, `${where}.chips`);
}

function assertStat(value: Record<string, unknown>, where: string) {
  assertKnownKeys(value, new Set(['type', 'label', 'count', 'good', 'from', 'fromStep', 'headline', 'better']), where);
  assertText(value.label, `${where}.label`, OVERVIEW_LIMITS.label);
  assertMatch(value.count, `${where}.count`);
  if (value.good !== undefined && !oneOf(['zero', 'nonzero'])(value.good)) throw new Error(`${where}.good must be zero or nonzero`);
  assertStatStart(value, where);
  if (value.headline !== undefined && typeof value.headline !== 'boolean') throw new Error(`${where}.headline must be true or false`);
  if (value.better !== undefined && !oneOf(['lower', 'higher'])(value.better)) throw new Error(`${where}.better must be lower or higher`);
}

function assertStatStart(value: Record<string, unknown>, where: string) {
  if (value.from !== undefined && value.fromStep !== undefined) throw new Error(`${where} takes from or fromStep, not both`);
  if (value.from !== undefined && !isTime(value.from)) throw new Error(`${where}.from must be milliseconds from the first event`);
  if (value.fromStep !== undefined && !wholeNumber(0, 100_000)(value.fromStep)) throw new Error(`${where}.fromStep must be a step index`);
}

function assertBeats(value: Record<string, unknown>, where: string) {
  assertKnownKeys(value, new Set(['type', 'beats']), where);
  if (!Array.isArray(value.beats) || !value.beats.length || value.beats.length > OVERVIEW_LIMITS.beats)
    throw new Error(`${where}.beats must list 1 to ${OVERVIEW_LIMITS.beats} beats`);
  for (const [index, beat] of value.beats.entries()) assertBeat(beat, `${where}.beats[${index}]`);
}

function assertNote(value: Record<string, unknown>, where: string) {
  assertKnownKeys(value, new Set(['type', 'text', 'from']), where);
  assertText(value.text, `${where}.text`, OVERVIEW_LIMITS.text);
  if (value.from !== undefined && !isTime(value.from)) throw new Error(`${where}.from must be milliseconds from the first event`);
}

const BLOCK_CHECKS = new Map<unknown, (value: Record<string, unknown>, where: string) => void>(
  Object.entries({ ...GUIDE_BLOCK_CHECKS, stat: assertStat, beats: assertBeats, note: assertNote }),
);

function assertBlock(value: unknown, where: string) {
  if (!isRecord(value)) throw new Error(`${where} must be an object`);
  const check = BLOCK_CHECKS.get(value.type);
  if (!check) throw new Error(`${where}.type must be ${OVERVIEW_BLOCK_TYPES.join(', ')}`);
  check(value, where);
}

export function assertOverview(value: unknown, name = 'overview'): asserts value is OverviewSpec {
  if (!isRecord(value)) throw new Error(`${name} must be an object`);
  if (value.version === 2) return assertOverviewLayout(value, name);
  assertKnownKeys(value, new Set(['version', 'blocks']), name);
  if (value.version !== 1) throw new Error(`${name}.version must be 1 or 2`);
  if (!Array.isArray(value.blocks) || value.blocks.length > OVERVIEW_LIMITS.blocks)
    throw new Error(`${name}.blocks must list at most ${OVERVIEW_LIMITS.blocks} blocks`);
  for (const [index, block] of value.blocks.entries()) assertBlock(block, `${name}.blocks[${index}]`);
  if (value.blocks.filter((block) => isRecord(block) && block.type === 'verdict').length > 1)
    throw new Error(`${name}.blocks may hold at most one verdict`);
  if (value.blocks.filter((block) => isRecord(block) && block.type === 'stat' && block.headline === true).length > 1)
    throw new Error(`${name}.blocks may hold at most one headline stat`);
  if (new TextEncoder().encode(JSON.stringify(value)).length > OVERVIEW_LIMITS.bytes)
    throw new Error(`${name} is larger than ${OVERVIEW_LIMITS.bytes / 1024} KiB`);
}

/** The spec with its human text cleaned (URL queries, e-mail addresses, opaque tokens, host rules). Matchers stay as written. */
export function redactOverviewWith(spec: OverviewSpec, rules: CompiledRedaction): OverviewSpec {
  if (spec.version === 2) return redactOverviewLayoutWith(spec, rules);
  const clean = (text: string, max: number) => cleanString(text, rules, max);
  return {
    version: 1,
    blocks: spec.blocks.map((block): OverviewBlock => {
      if (block.type === 'stat') return { ...block, label: clean(block.label, OVERVIEW_LIMITS.label) };
      if (block.type === 'note') return { ...block, text: clean(block.text, OVERVIEW_LIMITS.text) };
      if (block.type !== 'beats') return redactGuideBlock(block, clean);
      return {
        ...block,
        beats: block.beats.map((beat) => ({
          ...beat,
          title: clean(beat.title, OVERVIEW_LIMITS.title),
          ...(beat.note ? { note: clean(beat.note, OVERVIEW_LIMITS.text) } : {}),
          ...(beat.chips
            ? { chips: beat.chips.map((chip) => ({ ...chip, ...(chip.label ? { label: clean(chip.label, OVERVIEW_LIMITS.label) } : {}) })) }
            : {}),
        })),
      };
    }),
  };
}

/** True when the spec has nothing to show; a layout is never empty because its slots fall back to session facts. */
export const isEmptyOverview = (spec: OverviewSpec) => spec.version === 1 && spec.blocks.length === 0;

export const redactOverview = (spec: OverviewSpec, redaction?: RedactionRules) => redactOverviewWith(spec, compileRedaction(redaction));
