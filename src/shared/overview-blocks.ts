import { assertKnownKeys, isRecord, oneOf, wholeNumber } from './validate.ts';

/**
 * The guide blocks of an Overview spec: a verdict, a what-changed scorecard, a short checklist that jumps to a tab, and
 * per-scenario results. Each is typed data with short text, so the tab reads in seconds and never as a wall of prose.
 */

export type OverviewResult = 'pass' | 'fail' | 'partial';
/** Which way a number should move: `lower` (requests, errors, milliseconds) or `higher` (frame rate, hits). */
export type OverviewBetter = 'lower' | 'higher';
/**
 * Tabs a guide step can open. `context` is legacy: stored specs may still name it, and it opens the Overview, where the
 * context now lives (views.ts `currentTab`).
 */
export type OverviewTab = 'network' | 'console' | 'performance' | 'context';

export interface OverviewVerdict {
  type: 'verdict';
  result: OverviewResult;
  title: string;
  detail?: string;
}

export interface OverviewMetric {
  label: string;
  baseline: number;
  candidate: number;
  unit?: string;
  better?: OverviewBetter;
}

/** The two sides a scorecard or scenario grid compares; absent names read "Baseline" and "This run". */
export interface OverviewSides {
  baselineLabel?: string;
  candidateLabel?: string;
}

export interface OverviewScorecard extends OverviewSides {
  type: 'scorecard';
  title?: string;
  rows: OverviewMetric[];
}

export interface OverviewGuideStep {
  title: string;
  detail?: string;
  tab?: OverviewTab;
  /** Network: search text, or `failed`, `slow` or `focus`. Console: search text, or a level (`error`, `warn`, ...). */
  filter?: string;
  at?: number;
  step?: number;
}

export interface OverviewGuide {
  type: 'guide';
  title?: string;
  steps: OverviewGuideStep[];
}

export interface OverviewScenario {
  label: string;
  /** One number per take; a single take may be a plain number. */
  baseline: number | number[];
  candidate: number | number[];
  note?: string;
}

export interface OverviewScenarios extends OverviewSides {
  type: 'scenarios';
  title?: string;
  /** What each number counts (`requests`, `ms`). */
  unit?: string;
  better?: OverviewBetter;
  rows: OverviewScenario[];
}

export type OverviewGuideBlock = OverviewVerdict | OverviewScorecard | OverviewGuide | OverviewScenarios;

export const GUIDE_LIMITS = {
  verdictTitle: 100,
  detail: 160,
  sideLabel: 24,
  unit: 16,
  metrics: 8,
  guideSteps: 5,
  filter: 60,
  scenarios: 30,
  takes: 10,
  scenarioLabel: 60,
} as const;

export const OVERVIEW_TABS = ['network', 'console', 'performance', 'context'] as const;
const RESULTS = ['pass', 'fail', 'partial'] as const;
const BETTER = ['lower', 'higher'] as const;
const MAX_TIME = 2 ** 40;
const MAX_VALUE = 1e12;

// oxlint-disable-next-line no-control-regex -- why: spec text is one line of plain text, so control characters are what this rejects.
const CONTROL = /[\u0000-\u001f\u007f]/;

export function assertText(value: unknown, where: string, max: number): asserts value is string {
  if (typeof value !== 'string' || !value.trim() || value.length > max || CONTROL.test(value))
    throw new Error(`${where} must be 1 to ${max} characters of plain text on one line`);
}

function optionalText(value: unknown, where: string, max: number) {
  if (value !== undefined) assertText(value, where, max);
}

export const isTime = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= MAX_TIME;
const isValue = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= MAX_VALUE;

function assertList(value: unknown, where: string, max: number): asserts value is unknown[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > max) throw new Error(`${where} must list 1 to ${max} items`);
}

function assertObject(value: unknown, where: string, keys: readonly string[]): asserts value is Record<string, unknown> {
  if (!isRecord(value)) throw new Error(`${where} must be an object`);
  assertKnownKeys(value, new Set(keys), where);
}

function assertSides(value: Record<string, unknown>, where: string) {
  optionalText(value.baselineLabel, `${where}.baselineLabel`, GUIDE_LIMITS.sideLabel);
  optionalText(value.candidateLabel, `${where}.candidateLabel`, GUIDE_LIMITS.sideLabel);
  optionalText(value.title, `${where}.title`, GUIDE_LIMITS.scenarioLabel);
}

function assertBetter(value: unknown, where: string) {
  if (value !== undefined && !oneOf(BETTER)(value)) throw new Error(`${where} must be lower or higher`);
}

function assertVerdict(value: Record<string, unknown>, where: string) {
  assertKnownKeys(value, new Set(['type', 'result', 'title', 'detail']), where);
  if (!oneOf(RESULTS)(value.result)) throw new Error(`${where}.result must be pass, fail or partial`);
  assertText(value.title, `${where}.title`, GUIDE_LIMITS.verdictTitle);
  optionalText(value.detail, `${where}.detail`, GUIDE_LIMITS.detail);
}

function assertMetric(value: unknown, where: string) {
  assertObject(value, where, ['label', 'baseline', 'candidate', 'unit', 'better']);
  assertText(value.label, `${where}.label`, GUIDE_LIMITS.scenarioLabel);
  if (!isValue(value.baseline)) throw new Error(`${where}.baseline must be a number`);
  if (!isValue(value.candidate)) throw new Error(`${where}.candidate must be a number`);
  optionalText(value.unit, `${where}.unit`, GUIDE_LIMITS.unit);
  assertBetter(value.better, `${where}.better`);
}

function assertScorecard(value: Record<string, unknown>, where: string) {
  assertKnownKeys(value, new Set(['type', 'title', 'baselineLabel', 'candidateLabel', 'rows']), where);
  assertSides(value, where);
  assertList(value.rows, `${where}.rows`, GUIDE_LIMITS.metrics);
  for (const [index, row] of value.rows.entries()) assertMetric(row, `${where}.rows[${index}]`);
}

function assertGuideStep(value: unknown, where: string) {
  assertObject(value, where, ['title', 'detail', 'tab', 'filter', 'at', 'step']);
  assertText(value.title, `${where}.title`, 80);
  optionalText(value.detail, `${where}.detail`, GUIDE_LIMITS.detail);
  if (value.tab !== undefined && !oneOf(OVERVIEW_TABS)(value.tab)) throw new Error(`${where}.tab must be ${OVERVIEW_TABS.join(', ')}`);
  optionalText(value.filter, `${where}.filter`, GUIDE_LIMITS.filter);
  if (value.filter !== undefined && value.tab !== 'network' && value.tab !== 'console')
    throw new Error(`${where}.filter needs tab network or console`);
  if (value.at !== undefined && !isTime(value.at)) throw new Error(`${where}.at must be milliseconds from the first event`);
  if (value.step !== undefined && !wholeNumber(0, 100_000)(value.step)) throw new Error(`${where}.step must be a step index`);
  if (value.tab === undefined && value.at === undefined && value.step === undefined)
    throw new Error(`${where} needs a tab, an at time or a step index`);
}

function assertGuide(value: Record<string, unknown>, where: string) {
  assertKnownKeys(value, new Set(['type', 'title', 'steps']), where);
  optionalText(value.title, `${where}.title`, GUIDE_LIMITS.scenarioLabel);
  assertList(value.steps, `${where}.steps`, GUIDE_LIMITS.guideSteps);
  for (const [index, step] of value.steps.entries()) assertGuideStep(step, `${where}.steps[${index}]`);
}

function assertTakes(value: unknown, where: string) {
  if (isValue(value)) return;
  if (!Array.isArray(value) || value.length === 0 || value.length > GUIDE_LIMITS.takes || !value.every(isValue))
    throw new Error(`${where} must be a number or 1 to ${GUIDE_LIMITS.takes} numbers, one per take`);
}

function assertScenario(value: unknown, where: string) {
  assertObject(value, where, ['label', 'baseline', 'candidate', 'note']);
  assertText(value.label, `${where}.label`, GUIDE_LIMITS.scenarioLabel);
  assertTakes(value.baseline, `${where}.baseline`);
  assertTakes(value.candidate, `${where}.candidate`);
  optionalText(value.note, `${where}.note`, GUIDE_LIMITS.detail);
}

function assertScenarios(value: Record<string, unknown>, where: string) {
  assertKnownKeys(value, new Set(['type', 'title', 'baselineLabel', 'candidateLabel', 'unit', 'better', 'rows']), where);
  assertSides(value, where);
  optionalText(value.unit, `${where}.unit`, GUIDE_LIMITS.unit);
  assertBetter(value.better, `${where}.better`);
  assertList(value.rows, `${where}.rows`, GUIDE_LIMITS.scenarios);
  for (const [index, row] of value.rows.entries()) assertScenario(row, `${where}.rows[${index}]`);
}

export const GUIDE_BLOCK_CHECKS = {
  verdict: assertVerdict,
  scorecard: assertScorecard,
  guide: assertGuide,
  scenarios: assertScenarios,
} as const satisfies Record<OverviewGuideBlock['type'], (value: Record<string, unknown>, where: string) => void>;

type Clean = (text: string, max: number) => string;

function cleanSides<T extends OverviewSides & { title?: string }>(block: T, clean: Clean): T {
  return {
    ...block,
    ...(block.title ? { title: clean(block.title, GUIDE_LIMITS.scenarioLabel) } : {}),
    ...(block.baselineLabel ? { baselineLabel: clean(block.baselineLabel, GUIDE_LIMITS.sideLabel) } : {}),
    ...(block.candidateLabel ? { candidateLabel: clean(block.candidateLabel, GUIDE_LIMITS.sideLabel) } : {}),
  };
}

/** Words a filter uses as a status or level, not text a person typed: they stay as written. */
const FILTER_KEYWORDS: ReadonlySet<string> = new Set(['failed', 'slow', 'focus', 'error', 'warn', 'warning', 'info', 'log', 'debug']);

const withFilter = <T extends { filter?: string }>(item: T, clean: Clean): T =>
  item.filter && !FILTER_KEYWORDS.has(item.filter.trim().toLowerCase())
    ? { ...item, filter: clean(item.filter, GUIDE_LIMITS.filter) }
    : item;

const withDetail = <T extends { detail?: string }>(item: T, clean: Clean): T =>
  item.detail ? { ...item, detail: clean(item.detail, GUIDE_LIMITS.detail) } : item;

/** A guide block with the text people read cleaned; numbers, tabs and times stay as written, and a filter keeps its status or level word. */
export function redactGuideBlock(block: OverviewGuideBlock, clean: Clean): OverviewGuideBlock {
  if (block.type === 'verdict') return withDetail({ ...block, title: clean(block.title, GUIDE_LIMITS.verdictTitle) }, clean);
  if (block.type === 'guide')
    return {
      ...block,
      ...(block.title ? { title: clean(block.title, GUIDE_LIMITS.scenarioLabel) } : {}),
      steps: block.steps.map((step) => withFilter(withDetail({ ...step, title: clean(step.title, 80) }, clean), clean)),
    };
  if (block.type === 'scorecard')
    return {
      ...cleanSides(block, clean),
      rows: block.rows.map((row) => ({ ...row, label: clean(row.label, GUIDE_LIMITS.scenarioLabel) })),
    };
  return {
    ...cleanSides(block, clean),
    rows: block.rows.map((row) => ({
      ...row,
      label: clean(row.label, GUIDE_LIMITS.scenarioLabel),
      ...(row.note ? { note: clean(row.note, GUIDE_LIMITS.detail) } : {}),
    })),
  };
}
