import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

import { isRecord } from '../../shared/validate.ts';
import { connect } from '../../suite/connection.ts';
import { assertCaptureUrl } from '../capture-steps.ts';
import { loadCaptureRedaction } from '../capture.ts';
import { launchChromium } from '../drivers/playwright.ts';
import { readStateFile } from '../drivers/storage-state.ts';
import { findFfmpeg, NO_FFMPEG_MESSAGE } from '../drivers/system-tools.ts';
import { StepBarrier } from './barrier.ts';
import { extractStateSecrets, sanitizeRunResult } from './redact.ts';
import { scheduleCases } from './scheduler.ts';
import { runSingleSide, slugId, type HelperFactory, type StateStore } from './side-runner.ts';
import { SuiteSync, type UploadConfig } from './suite-sync.ts';
import type { CaseRunResult, RecordingCase, RecordingSpec, RunScriptOptions, RunScriptResult, SideTarget } from './types.ts';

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
  const secrets = new Set<string>();
  const inspect = async (path: string) => {
    const verified = await readStateFile(path);
    const parsed: unknown = JSON.parse(await readFile(verified, 'utf8'));
    for (const secret of extractStateSecrets(parsed)) secrets.add(secret);
    return verified;
  };
  const defaultState = options.defaultState ? await inspect(options.defaultState) : undefined;
  const named: Record<string, string> = {};
  for (const [key, path] of Object.entries(options.sessionStates)) named[key] = await inspect(path);
  return { ...(defaultState ? { defaultState } : {}), named, secrets: [...secrets] };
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

function isCaseResult(entry: unknown): entry is CaseRunResult {
  return isRecord(entry) && typeof entry.id === 'string' && Array.isArray(entry.sides);
}

async function mergePreviousResult(outputRoot: string, updated: readonly CaseRunResult[], spec: RecordingSpec): Promise<CaseRunResult[]> {
  const resultPath = join(outputRoot, 'result.json');
  const existingText = await readFile(resultPath, 'utf8').catch(() => null);
  if (!existingText) return [...updated];
  try {
    const parsed: unknown = JSON.parse(existingText);
    if (!isRecord(parsed) || !Array.isArray(parsed.cases)) return [...updated];
    const byId = new Map<string, CaseRunResult>();
    for (const entry of parsed.cases) {
      if (isCaseResult(entry)) byId.set(entry.id, entry);
    }
    for (const item of updated) byId.set(item.id, item);
    return spec.cases.flatMap((definition) => {
      const found = byId.get(definition.id);
      return found ? [found] : [];
    });
  } catch {
    return [...updated];
  }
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

  const states = await loadStateStore(options);
  const redaction = await loadCaptureRedaction({ ...(options.configFile ? { configFile: options.configFile } : {}), env });
  const ffmpeg = options.video ? await ensureFfmpeg(env) : undefined;
  const suiteSync = await createSuiteSync(spec, options, suiteId, sides);

  const browser = await launchChromium({ headless: !options.headed }, env);
  try {
    const executed = await scheduleCases(selected, options.concurrency, async (item): Promise<CaseRunResult> => {
      deps.onCaseStart?.(item);
      const barrier = new StepBarrier(sides.map((side) => side.name));
      const sideResults = await Promise.all(
        sides.map((target) =>
          runSingleSide({
            browser,
            spec,
            item,
            target,
            singleSide: sides.length === 1,
            options,
            outputRoot,
            suiteId,
            states,
            barrier,
            ...(redaction ? { redaction } : {}),
            ...(ffmpeg ? { ffmpeg } : {}),
            ...(suiteSync ? { suiteSync } : {}),
            ...(deps.helperFactory ? { helperFactory: deps.helperFactory } : {}),
          }),
        ),
      );
      const verdict = sideResults.every((side) => side.verdict === 'passed') ? 'passed' : 'failed';
      const result: CaseRunResult = { id: item.id, title: item.title, timing: item.timing === true, verdict, sides: sideResults };
      deps.onCaseFinish?.(result);
      return result;
    });

    const merged = options.only.length ? await mergePreviousResult(outputRoot, executed, spec) : executed;
    const warnings = merged.flatMap((item) => item.sides.flatMap((side) => side.warnings.map((w) => `${item.id}/${side.side}: ${w}`)));
    const rawResult: RunScriptResult = {
      success: executed.every((item) => item.verdict === 'passed'),
      title: spec.title,
      ...(suiteSync || options.suiteId ? { suite: { id: suiteId, ...(suiteSync ? { url: suiteSync.url } : {}) } } : {}),
      sides: sides.map((side) => side.name),
      output: outputRoot,
      cases: merged,
      warnings,
    };
    const clean = sanitizeRunResult(rawResult, states.secrets, redaction);
    await writeFile(join(outputRoot, 'result.json'), `${JSON.stringify(clean, null, 2)}\n`);
    return clean;
  } finally {
    await browser.close().catch(() => null);
  }
}
