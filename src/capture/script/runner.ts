import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

import type { Browser } from 'playwright-core';

import type { RedactionRules } from '../../shared/redaction.ts';
import { isRecord } from '../../shared/validate.ts';
import { connect } from '../../suite/connection.ts';
import { assertCaptureUrl } from '../capture-steps.ts';
import { loadCaptureRedaction } from '../capture.ts';
import { launchChromium } from '../drivers/playwright.ts';
import { findFfmpeg, NO_FFMPEG_MESSAGE } from '../drivers/system-tools.ts';
import { StepBarrier } from './barrier.ts';
import { redactOutputText, sanitizeRunResult } from './redact.ts';
import { scheduleCases } from './scheduler.ts';
import {
  beginSideSlot,
  createStateStore,
  loadStateFileSecrets,
  runSingleSide,
  slugId,
  type HelperFactory,
  type SideRunContext,
  type StateStore,
} from './side-runner.ts';
import { SuiteSync, type UploadConfig } from './suite-sync.ts';
import type { CaseRunResult, RecordingCase, RecordingSpec, RunScriptOptions, RunScriptResult, SideRunResult, SideTarget } from './types.ts';

const execFileAsync = promisify(execFile);

export type { HelperFactory } from './side-runner.ts';

export interface RunExecutionDeps {
  readonly env?: NodeJS.ProcessEnv;
  readonly helperFactory?: HelperFactory;
  readonly onCaseStart?: (item: RecordingCase) => void;
  readonly onCaseFinish?: (result: CaseRunResult) => void;
}

/** Resolves the active sides and their origins from CLI flags and the script's `sides` map. */
export function resolveSideTargets(
  spec: RecordingSpec,
  options: Pick<RunScriptOptions, 'explicitSides' | 'origins' | 'sideSelection'>,
): SideTarget[] {
  const map = new Map<string, string>();
  for (const [name, origin] of Object.entries(spec.sides ?? {})) map.set(name, origin);
  for (const [name, origin] of Object.entries(options.origins)) map.set(name, origin);
  for (const side of options.explicitSides) map.set(side.name, side.origin);

  const explicit = options.explicitSides.map((side) => side.name);
  const fallback = explicit.length ? explicit : [...map.keys()];
  const chosen = options.sideSelection?.length ? options.sideSelection : fallback;

  if (chosen.length === 0) {
    throw new Error('no side origins configured; pass --side main=https://... [--side pr=https://...] or declare sides in the script');
  }
  return [...new Set(chosen)].map((name) => {
    const origin = map.get(name);
    if (!origin) {
      const known = map.size ? ` (available: ${[...map.keys()].join(', ')})` : '';
      throw new Error(`no origin configured for side "${name}"${known}; pass --side ${name}=https://... or --origin ${name}=https://...`);
    }
    assertCaptureUrl(origin, `side ${name}`);
    return { name, origin };
  });
}

async function loadStateStore(options: Pick<RunScriptOptions, 'defaultState' | 'sessionStates'>): Promise<StateStore> {
  const store = createStateStore();
  const defaultState = options.defaultState ? await loadStateFileSecrets(options.defaultState, store) : undefined;
  const named: Record<string, string> = {};
  for (const [key, path] of Object.entries(options.sessionStates)) named[key] = await loadStateFileSecrets(path, store);
  return createStateStore({ ...(defaultState ? { defaultState } : {}), named, secrets: store.secrets });
}

async function ensureFfmpeg(env: NodeJS.ProcessEnv): Promise<string> {
  const configured = env.FFMPEG_PATH;
  const binary = configured ?? findFfmpeg(env) ?? 'ffmpeg';
  await execFileAsync(binary, ['-version']).catch(() => {
    throw new Error(configured ? `--video: cannot run ffmpeg at ${configured}` : NO_FFMPEG_MESSAGE);
  });
  return binary;
}

function selectCases(spec: RecordingSpec, only: readonly string[]): RecordingCase[] {
  const unknown = only.find((id) => !spec.cases.some((item) => item.id === id));
  if (unknown) {
    throw new Error(`--only ${unknown} is not in the script (cases: ${spec.cases.map((item) => item.id).join(', ')})`);
  }
  const wanted = new Set(only);
  return spec.cases.filter((item) => wanted.has(item.id));
}

function isSideResult(entry: unknown): entry is SideRunResult {
  return isRecord(entry) && typeof entry.side === 'string' && (entry.verdict === 'passed' || entry.verdict === 'failed');
}

function isCaseResult(entry: unknown): entry is CaseRunResult {
  return isRecord(entry) && typeof entry.id === 'string' && Array.isArray(entry.sides) && entry.sides.every(isSideResult);
}

interface PreviousRunSnapshot {
  readonly cases: CaseRunResult[];
  readonly sides: string[];
}

async function readPreviousResult(outputRoot: string): Promise<PreviousRunSnapshot | undefined> {
  const resultPath = join(outputRoot, 'result.json');
  const existingText = await readFile(resultPath, 'utf8').catch(() => null);
  if (!existingText) return undefined;
  try {
    const parsed: unknown = JSON.parse(existingText);
    if (!isRecord(parsed) || !Array.isArray(parsed.cases)) return undefined;
    const cases = parsed.cases.filter(isCaseResult);
    const sideSet = new Set<string>();
    if (Array.isArray(parsed.sides)) {
      for (const side of parsed.sides) {
        if (typeof side === 'string') sideSet.add(side);
      }
    }
    for (const item of cases) {
      for (const side of item.sides) sideSet.add(side.side);
    }
    return { cases, sides: [...sideSet] };
  } catch {
    return undefined;
  }
}

/** Collects every side name known to this script, CLI flags, suite or previous run so single-side re-runs keep `${id}-${side}`. */
export function collectKnownSides(params: {
  readonly activeSides: readonly SideTarget[];
  readonly spec: Pick<RecordingSpec, 'sides'>;
  readonly origins: Readonly<Record<string, string>>;
  readonly suiteTargets?: readonly string[];
  readonly previousSides?: readonly string[];
}): string[] {
  const known = new Set<string>();
  for (const side of params.previousSides ?? []) known.add(side);
  for (const side of Object.keys(params.spec.sides ?? {})) known.add(side);
  for (const side of Object.keys(params.origins)) known.add(side);
  for (const side of params.suiteTargets ?? []) known.add(side);
  for (const side of params.activeSides) known.add(side.name);
  return [...known];
}

function mergeOneCase(prev: CaseRunResult, next: CaseRunResult, sideOrder: readonly string[]): CaseRunResult {
  const bySide = new Map<string, SideRunResult>();
  for (const side of prev.sides) bySide.set(side.side, side);
  for (const side of next.sides) bySide.set(side.side, side);
  const orderedNames = [...new Set([...sideOrder, ...prev.sides.map((side) => side.side), ...next.sides.map((side) => side.side)])];
  const mergedSides = orderedNames.flatMap((name) => {
    const found = bySide.get(name);
    return found ? [found] : [];
  });
  const verdict = mergedSides.every((side) => side.verdict === 'passed') ? 'passed' : 'failed';
  return {
    id: next.id,
    title: next.title,
    timing: next.timing,
    verdict,
    sides: mergedSides,
    ...(next.error ? { error: next.error } : {}),
  };
}

/** Merges updated case/side results into a prior run snapshot per side and recomputes each merged case's verdict. */
export function mergeCaseResults(
  previous: readonly CaseRunResult[],
  updated: readonly CaseRunResult[],
  spec: Pick<RecordingSpec, 'cases'>,
  sideOrder: readonly string[] = [],
): CaseRunResult[] {
  const byId = new Map<string, CaseRunResult>();
  for (const entry of previous) byId.set(entry.id, entry);
  for (const item of updated) {
    const prior = byId.get(item.id);
    byId.set(item.id, prior ? mergeOneCase(prior, item, sideOrder) : item);
  }
  return spec.cases.flatMap((definition) => {
    const found = byId.get(definition.id);
    return found ? [found] : [];
  });
}

function collectMergedSideNames(cases: readonly CaseRunResult[], knownSides: readonly string[]): string[] {
  const present = new Set<string>();
  for (const item of cases) {
    for (const side of item.sides) present.add(side.side);
  }
  const ordered = knownSides.filter((side) => present.has(side));
  for (const side of present) {
    if (!ordered.includes(side)) ordered.push(side);
  }
  return ordered;
}

function uploadConfig(options: RunScriptOptions): UploadConfig {
  return {
    ...(options.uploadUrl ? { uploadUrl: options.uploadUrl } : {}),
    ...(options.serverName ? { serverName: options.serverName } : {}),
    ...(options.headerFile ? { headerFile: options.headerFile } : {}),
  };
}

async function createSuiteSync(
  spec: RecordingSpec,
  options: RunScriptOptions,
  suiteId: string,
  sides: readonly SideTarget[],
): Promise<SuiteSync | undefined> {
  if (!options.upload && !options.uploadUrl) return undefined;
  const upload = uploadConfig(options);
  const connection = await connect({
    ...(upload.uploadUrl ? { 'upload-url': upload.uploadUrl } : {}),
    ...(upload.serverName ? { server: upload.serverName } : {}),
    ...(upload.headerFile ? { 'header-file': upload.headerFile } : {}),
  });
  const profile = options.profile ?? spec.profile;
  const baseline = spec.baseline ?? (sides.length > 1 ? sides[0]?.name : undefined);
  const sync = new SuiteSync(
    connection,
    {
      id: suiteId,
      title: spec.title,
      ...(profile ? { profile } : {}),
      ...(spec.source ? { source: spec.source } : {}),
      ...(options.people.length ? { people: [...options.people] } : {}),
      ...(spec.summary ? { summary: spec.summary } : {}),
      ...(baseline ? { baseline } : {}),
    },
    { ...upload, forceLogin: options.login },
  );
  await sync.register();
  return sync;
}

export interface RunCaseSidesParams {
  readonly browser: Browser;
  readonly spec: RecordingSpec;
  readonly item: RecordingCase;
  readonly sides: readonly SideTarget[];
  readonly singleSide: boolean;
  readonly options: RunScriptOptions;
  readonly outputRoot: string;
  readonly suiteId: string;
  readonly states: StateStore;
  readonly redaction?: RedactionRules;
  readonly ffmpeg?: string;
  readonly suiteSync?: SuiteSync;
  readonly helperFactory?: HelperFactory;
  readonly barrierTimeoutMs?: number;
  readonly runSide?: (ctx: SideRunContext) => Promise<SideRunResult>;
}

/** A failed side result whose error text is redacted before it reaches local output or the suite. */
function failedSide(target: SideTarget, error: unknown, secrets: readonly string[], redaction?: RedactionRules): SideRunResult {
  const message = error instanceof Error ? error.message : String(error);
  return {
    side: target.name,
    origin: target.origin,
    verdict: 'failed',
    steps: 0,
    checks: [],
    warnings: [],
    error: redactOutputText(message, secrets, redaction),
  };
}

/**
 * Resolves suite slots for every side before creating the lockstep barrier so skipped or failed-setup sides never
 * block peers, and waits for every active side's cleanup to finish before returning.
 */
export async function runCaseSides(params: RunCaseSidesParams): Promise<CaseRunResult> {
  const { item, sides, singleSide, options, states, redaction, suiteSync } = params;
  const retry = options.only.length > 0 || options.rerecord;
  const outcomes = await Promise.all(
    sides.map(async (target) => {
      try {
        return {
          target,
          outcome: await beginSideSlot({
            item,
            target,
            singleSide,
            retry,
            states,
            ...(suiteSync ? { suiteSync } : {}),
            ...(redaction ? { redaction } : {}),
          }),
        };
      } catch (error) {
        return { target, outcome: { kind: 'failed' as const, result: failedSide(target, error, states.secrets, redaction) } };
      }
    }),
  );

  const ready = outcomes.filter((entry) => entry.outcome.kind === 'ready');
  const barrier = new StepBarrier(
    ready.map((entry) => entry.target.name),
    params.barrierTimeoutMs,
  );
  const executeSide = params.runSide ?? runSingleSide;
  const ranBySide = new Map<string, SideRunResult>();
  await Promise.all(
    ready.map(async ({ target, outcome }) => {
      if (outcome.kind !== 'ready') return;
      try {
        const result = await executeSide({
          browser: params.browser,
          spec: params.spec,
          item,
          target,
          singleSide,
          options,
          outputRoot: params.outputRoot,
          suiteId: params.suiteId,
          states,
          barrier,
          slotResolved: true,
          ...(outcome.slot ? { slot: outcome.slot } : {}),
          ...(redaction ? { redaction } : {}),
          ...(params.ffmpeg ? { ffmpeg: params.ffmpeg } : {}),
          ...(suiteSync ? { suiteSync } : {}),
          ...(params.helperFactory ? { helperFactory: params.helperFactory } : {}),
        });
        ranBySide.set(target.name, result);
      } catch (error) {
        barrier.leave(target.name, error);
        ranBySide.set(target.name, failedSide(target, error, states.secrets, redaction));
      }
    }),
  );

  const sideResults = outcomes.map(({ target, outcome }) =>
    outcome.kind === 'ready' ? (ranBySide.get(target.name) ?? failedSide(target, 'missing side result', [])) : outcome.result,
  );
  const verdict = sideResults.every((side) => side.verdict === 'passed') ? 'passed' : 'failed';
  return { id: item.id, title: item.title, timing: item.timing === true, verdict, sides: sideResults };
}

function assembleRunResult(params: {
  readonly spec: RecordingSpec;
  readonly options: RunScriptOptions;
  readonly sides: readonly SideTarget[];
  readonly knownSides: readonly string[];
  readonly previous?: PreviousRunSnapshot;
  readonly executed: readonly CaseRunResult[];
  readonly suiteId: string;
  readonly suiteSync?: SuiteSync;
  readonly outputRoot: string;
}): RunScriptResult {
  const { spec, options, sides, knownSides, previous, executed, suiteId, suiteSync, outputRoot } = params;
  const partialRun = options.only.length > 0 || sides.length < knownSides.length;
  const merged = partialRun && previous ? mergeCaseResults(previous.cases, executed, spec, knownSides) : [...executed];
  const mergedSides = partialRun && previous ? collectMergedSideNames(merged, knownSides) : sides.map((side) => side.name);
  const warnings = merged.flatMap((item) => item.sides.flatMap((side) => side.warnings.map((w) => `${item.id}/${side.side}: ${w}`)));
  return {
    success: merged.every((item) => item.verdict === 'passed'),
    title: spec.title,
    ...(suiteSync || options.suiteId ? { suite: { id: suiteId, ...(suiteSync ? { url: suiteSync.url } : {}) } } : {}),
    sides: mergedSides,
    output: outputRoot,
    cases: merged,
    warnings,
  };
}

/** Executes a loaded recording script across configured sides, writing replays and optional suite updates. */
export async function runRecordingScript(
  spec: RecordingSpec,
  options: RunScriptOptions,
  deps: RunExecutionDeps = {},
): Promise<RunScriptResult> {
  const env = deps.env ?? {};
  const sides = resolveSideTargets(spec, options);
  const selected = options.only.length ? selectCases(spec, options.only) : [...spec.cases];
  const suiteId = options.suiteId ?? spec.id ?? slugId(spec.title);
  const outputRoot = resolve(options.output ?? join('replays-run', suiteId));
  await mkdir(outputRoot, { recursive: true });

  const previous = await readPreviousResult(outputRoot);
  const states = await loadStateStore(options);
  const redaction = await loadCaptureRedaction({ ...(options.configFile ? { configFile: options.configFile } : {}), env });
  const ffmpeg = options.video ? await ensureFfmpeg(env) : undefined;
  const suiteSync = await createSuiteSync(spec, options, suiteId, sides);
  const knownSides = collectKnownSides({
    activeSides: sides,
    spec,
    origins: options.origins,
    ...(suiteSync ? { suiteTargets: suiteSync.knownTargets() } : {}),
    ...(previous ? { previousSides: previous.sides } : {}),
  });
  const singleSide = knownSides.length <= 1;

  const browser = await launchChromium({ headless: !options.headed }, env);
  try {
    const executed = await scheduleCases(selected, options.concurrency, async (item): Promise<CaseRunResult> => {
      deps.onCaseStart?.(item);
      const result = await runCaseSides({
        browser,
        spec,
        item,
        sides,
        singleSide,
        options,
        outputRoot,
        suiteId,
        states,
        ...(redaction ? { redaction } : {}),
        ...(ffmpeg ? { ffmpeg } : {}),
        ...(suiteSync ? { suiteSync } : {}),
        ...(deps.helperFactory ? { helperFactory: deps.helperFactory } : {}),
      });
      deps.onCaseFinish?.(result);
      return result;
    });

    const rawResult = assembleRunResult({
      spec,
      options,
      sides,
      knownSides,
      executed,
      suiteId,
      outputRoot,
      ...(previous ? { previous } : {}),
      ...(suiteSync ? { suiteSync } : {}),
    });
    const clean = sanitizeRunResult(rawResult, states.secrets, redaction);
    await writeFile(join(outputRoot, 'result.json'), `${JSON.stringify(clean, null, 2)}\n`);
    return clean;
  } finally {
    await browser.close().catch(() => null);
  }
}
