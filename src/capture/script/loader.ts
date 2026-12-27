import { access } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { isProfileId } from '../../shared/profiles.ts';
import { assertReplayId } from '../../shared/replay.ts';
import { assertSummary, MAX_TARGET_LENGTH } from '../../shared/review-suite.ts';
import { isRecord } from '../../shared/validate.ts';
import { assertCaptureUrl } from '../capture-steps.ts';
import { parseViewport } from '../capture.ts';
import type { RecordingCase, RecordingSpec } from './types.ts';

const CASE_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9-]{0,79}$/;
const MAX_TITLE = 160;
const FORBIDDEN_VERDICT_KEYS = ['verdict', 'status', 'pass'] as const;

function assertNoManualVerdict(raw: Record<string, unknown>, where: string): void {
  for (const key of FORBIDDEN_VERDICT_KEYS) {
    if (key in raw) throw new Error(`${where} cannot set "${key}"; pass or fail comes only from expect checks`);
  }
}

function assertTitle(value: unknown, where: string): string {
  if (typeof value !== 'string' || !value.trim() || value.length > MAX_TITLE) {
    throw new Error(`${where} must be a non-empty string of at most ${MAX_TITLE} characters`);
  }
  return value.trim();
}

function parseSides(value: unknown): Record<string, string> | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) throw new Error('script.sides must be an object mapping side names to origins');
  const sides: Record<string, string> = {};
  for (const [name, origin] of Object.entries(value)) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,39}$/.test(name)) {
      throw new Error(`script.sides.${name} must use letters, digits, hyphens or underscores`);
    }
    if (typeof origin !== 'string') throw new Error(`script.sides.${name} must be an origin URL string`);
    assertCaptureUrl(origin, `script.sides.${name}`);
    sides[name] = origin;
  }
  return sides;
}

function validateCaseViewport(value: unknown, where: string): { width: number; height: number } | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'string') return parseViewport(value);
  if (!isRecord(value)) throw new Error(`${where} must be a WxH string or { width, height } object`);
  const { width, height } = value;
  if (
    typeof width !== 'number' ||
    typeof height !== 'number' ||
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 100 ||
    height < 100 ||
    width > 99_999 ||
    height > 99_999
  ) {
    throw new Error(`${where} needs integer width and height between 100 and 99999`);
  }
  return { width, height };
}

function isCallable<T extends (...args: never[]) => unknown>(value: unknown): value is T {
  return typeof value === 'function';
}

function validateCase(raw: unknown, index: number): RecordingCase {
  const where = `cases[${index}]`;
  if (!isRecord(raw)) throw new Error(`${where} must be an object`);
  assertNoManualVerdict(raw, where);
  const { id, title, timing, viewport, setup, run, cleanup } = raw;
  if (typeof id !== 'string' || !CASE_ID_PATTERN.test(id)) {
    throw new Error(`${where}.id must be 1 to 80 letters, digits or hyphens starting with a letter or digit`);
  }
  const validTitle = assertTitle(title, `${where}.title`);
  if (!isCallable<RecordingCase['run']>(run)) throw new Error(`${where}.run must be an async function`);
  if (setup !== undefined && !isCallable<NonNullable<RecordingCase['setup']>>(setup)) {
    throw new Error(`${where}.setup must be a function`);
  }
  if (cleanup !== undefined && !isCallable<NonNullable<RecordingCase['cleanup']>>(cleanup)) {
    throw new Error(`${where}.cleanup must be a function`);
  }
  if (timing !== undefined && typeof timing !== 'boolean') throw new Error(`${where}.timing must be true or false`);
  const parsedViewport = validateCaseViewport(viewport, `${where}.viewport`);
  return {
    id,
    title: validTitle,
    ...(timing === undefined ? {} : { timing }),
    ...(parsedViewport ? { viewport: parsedViewport } : {}),
    ...(setup === undefined ? {} : { setup }),
    run,
    ...(cleanup === undefined ? {} : { cleanup }),
  };
}

function optionalText(value: unknown, where: string, max = Number.POSITIVE_INFINITY): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new Error(`${where} must be a non-empty string${Number.isFinite(max) ? ` of at most ${max} characters` : ''}`);
  }
  return value;
}

/** The script's optional suite fields (id, baseline, profile, source, summary), each checked. */
function specMeta(value: Record<string, unknown>, sourceLabel: string) {
  const id = optionalText(value.id, `${sourceLabel}.id`);
  if (id !== undefined) assertReplayId(id);
  if (value.profile !== undefined && !isProfileId(value.profile)) throw new Error(`${sourceLabel}.profile must be a valid profile id`);
  const baseline = optionalText(value.baseline, `${sourceLabel}.baseline`, MAX_TARGET_LENGTH);
  const source = optionalText(value.source, `${sourceLabel}.source`);
  if (value.summary !== undefined) assertSummary(value.summary, `${sourceLabel}.summary`);
  return {
    ...(id ? { id } : {}),
    ...(baseline ? { baseline } : {}),
    ...(typeof value.profile === 'string' ? { profile: value.profile } : {}),
    ...(source ? { source } : {}),
    ...(typeof value.summary === 'string' ? { summary: value.summary } : {}),
  };
}

function validateCases(value: unknown, sourceLabel: string): RecordingCase[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`${sourceLabel}.cases must be a non-empty array of recording cases`);
  }
  const cases = value.map((entry, index) => validateCase(entry, index));
  const seen = new Set<string>();
  for (const item of cases) {
    if (seen.has(item.id)) throw new Error(`${sourceLabel}.cases has duplicate case id "${item.id}"`);
    seen.add(item.id);
  }
  return cases;
}

/** Validates an imported recording script specification before any browser starts. */
export function validateRecordingSpec(value: unknown, sourceLabel = 'script'): RecordingSpec {
  if (!isRecord(value)) throw new Error(`${sourceLabel}: recording script must export an object with title and cases`);
  assertNoManualVerdict(value, sourceLabel);
  const title = assertTitle(value.title, `${sourceLabel}.title`);
  const meta = specMeta(value, sourceLabel);
  const sides = parseSides(value.sides);
  const cases = validateCases(value.cases, sourceLabel);
  return { title, cases, ...meta, ...(sides ? { sides } : {}) };
}

function extractModuleSpec(mod: unknown): unknown {
  if (!isRecord(mod)) return undefined;
  if (isRecord(mod.default)) return mod.default;
  if (isRecord(mod.recording)) return mod.recording;
  if ('cases' in mod) return mod;
  return undefined;
}

/**
 * Loads and validates a local `.rec.ts` (or `.ts`/`.mjs`/`.js`) recording script via Node's native ESM + type-stripping
 * loader. Scripts only ever execute locally in the CLI, never on the server or in the viewer.
 */
export async function loadRecordingScript(scriptPath: string): Promise<RecordingSpec> {
  const absolute = resolve(scriptPath);
  await access(absolute).catch(() => {
    throw new Error(`cannot read recording script: ${absolute}`);
  });
  let loaded: unknown;
  try {
    loaded = await import(pathToFileURL(absolute).href);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`failed to load recording script ${scriptPath}: ${detail}`, { cause: error });
  }
  return validateRecordingSpec(extractModuleSpec(loaded), scriptPath);
}
