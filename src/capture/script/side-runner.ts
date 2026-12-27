import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import type { Browser, BrowserContext, Page } from 'playwright-core';

import type { RedactionRules } from '../../shared/redaction.ts';
import { assertReplayId } from '../../shared/replay.ts';
import { isRecord } from '../../shared/validate.ts';
import { replayIdFor } from '../../suite/record.ts';
import { buildAgentBundle, type EpochStep } from '../agent-bundle.ts';
import { inputsVisible } from '../capture-privacy.ts';
import { assertCaptureUrl } from '../capture-steps.ts';
import { parseViewport } from '../capture.ts';
import { cdpLike } from '../drivers/playwright.ts';
import { readStateFile } from '../drivers/storage-state.ts';
import { sanitizeReplayBundle, sanitizeUrl } from '../sanitize.ts';
import { RecorderSession } from '../session.ts';
import type { StepBarrier } from './barrier.ts';
import {
  computeVerdict,
  createCaseExpect,
  evaluateBundleChecks,
  focusMarkersFromChecks,
  measureFromChecks,
  type StepEndMark,
} from './checks.ts';
import { redactOutputText } from './redact.ts';
import type { RunSlot, SuiteSync } from './suite-sync.ts';
import type {
  CaseContext,
  RecordingCase,
  RecordingSpec,
  RunScriptOptions,
  SecondarySession,
  SetupContext,
  SideRunResult,
  SideTarget,
} from './types.ts';
import { guardWaitForTimeout, until } from './waits.ts';

const execFileAsync = promisify(execFile);

export type HelperFactory = (page: Page, origin: string) => Record<string, unknown>;

export interface StateStore {
  readonly defaultState?: string;
  readonly named: Readonly<Record<string, string>>;
  readonly secrets: readonly string[];
}

export interface SideRunContext {
  readonly browser: Browser;
  readonly spec: RecordingSpec;
  readonly item: RecordingCase;
  readonly target: SideTarget;
  readonly singleSide: boolean;
  readonly options: RunScriptOptions;
  readonly outputRoot: string;
  readonly suiteId: string;
  readonly states: StateStore;
  readonly barrier: StepBarrier;
  readonly redaction?: RedactionRules;
  readonly ffmpeg?: string;
  readonly suiteSync?: SuiteSync;
  readonly helperFactory?: HelperFactory;
}

export function slugId(value: string): string {
  const cleaned = value
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  return assertReplayId(cleaned || 'recording');
}

function stateFor(store: StateStore, side: string, sessionName?: string): string | undefined {
  if (sessionName) return store.named[`${side}:${sessionName}`] ?? store.named[sessionName] ?? store.defaultState;
  return store.named[side] ?? store.defaultState;
}

function resolveViewport(item: RecordingCase, fallback: { readonly width: number; readonly height: number }) {
  if (!item.viewport) return { width: fallback.width, height: fallback.height };
  return typeof item.viewport === 'string' ? parseViewport(item.viewport) : { width: item.viewport.width, height: item.viewport.height };
}

function firstErrorLine(error: unknown, secrets: readonly string[], redaction?: RedactionRules): string {
  const raw = (error instanceof Error ? error.message : String(error)).split('\n')[0]?.trim() ?? 'unknown error';
  return redactOutputText(raw.slice(0, 300), secrets, redaction);
}

async function writeVideoFile(ffmpeg: string, webmPath: string, mp4Path: string): Promise<void> {
  await execFileAsync(ffmpeg, ['-y', '-loglevel', 'error', '-i', webmPath, '-movflags', '+faststart', '-pix_fmt', 'yuv420p', mp4Path]);
}

function createSessionFactory(
  ctx: SideRunContext,
  viewport: { width: number; height: number },
  warnings: string[],
  opened: SecondarySession[],
) {
  return async (
    name: string,
    opts: { readonly state?: string; readonly viewport?: { readonly width: number; readonly height: number } } = {},
  ): Promise<SecondarySession> => {
    const state = opts.state ? await readStateFile(opts.state) : stateFor(ctx.states, ctx.target.name, name);
    const secondaryContext = await ctx.browser.newContext({
      viewport: opts.viewport ? { width: opts.viewport.width, height: opts.viewport.height } : viewport,
      ...(state ? { storageState: state } : {}),
    });
    const rawPage = await secondaryContext.newPage();
    const page = guardWaitForTimeout(rawPage, (warning) => warnings.push(`[session:${name}] ${warning}`));
    const secondary: SecondarySession = {
      name,
      page,
      context: secondaryContext,
      open: async (pathOrUrl: string) => {
        const href = new URL(pathOrUrl, ctx.target.origin).href;
        assertCaptureUrl(href, `session(${name}).open`);
        await page.goto(href, { waitUntil: 'load', timeout: 30_000 });
      },
      until,
      close: async () => {
        await secondaryContext.close().catch(() => undefined);
      },
    };
    opened.push(secondary);
    return secondary;
  };
}

function buildSetupContext(
  ctx: SideRunContext,
  page: Page,
  viewport: { width: number; height: number },
  state: { readonly warnings: string[]; readonly secondaries: SecondarySession[] },
): SetupContext {
  const open = async (pathOrUrl: string) => {
    const href = new URL(pathOrUrl, ctx.target.origin).href;
    assertCaptureUrl(href, 'open');
    await page.goto(href, { waitUntil: 'load', timeout: 30_000 });
  };
  return {
    side: ctx.target.name,
    origin: ctx.target.origin,
    page,
    helpers: ctx.helperFactory ? ctx.helperFactory(page, ctx.target.origin) : {},
    open,
    until,
    session: createSessionFactory(ctx, viewport, state.warnings, state.secondaries),
  };
}

async function runCleanup(
  ctx: SideRunContext,
  viewport: { width: number; height: number },
  setupData: unknown,
  warnings: string[],
): Promise<void> {
  if (!ctx.item.cleanup) return;
  const secondaries: SecondarySession[] = [];
  const state = stateFor(ctx.states, ctx.target.name);
  // why: running cleanup in a separate unrecorded context guarantees cleanup traffic never enters the recorded HAR.
  const cleanupContext = await ctx.browser.newContext({ viewport, ...(state ? { storageState: state } : {}) }).catch(() => undefined);
  if (!cleanupContext) return;
  try {
    const rawPage = await cleanupContext.newPage();
    const page = guardWaitForTimeout(rawPage, (warning) => warnings.push(`[cleanup] ${warning}`));
    const base = buildSetupContext(ctx, page, viewport, { warnings, secondaries });
    await ctx.item.cleanup({ ...base, data: setupData });
  } catch {
    // why: cleanup errors must not hide the case's recorded checks and verdict.
  } finally {
    for (const secondary of secondaries) await secondary.close();
    await cleanupContext.close().catch(() => undefined);
  }
}

/** The HAR without the requests made before recording started (the case's setup), so checks and the replay skip them. */
export function harSince(har: unknown, origin: number): unknown {
  if (!isRecord(har) || !isRecord(har.log) || !Array.isArray(har.log.entries)) return har;
  const entries = har.log.entries.filter(
    (entry: unknown) => !isRecord(entry) || typeof entry.startedDateTime !== 'string' || Date.parse(entry.startedDateTime) >= origin,
  );
  return { ...har, log: { ...har.log, entries } };
}

async function finalizeSideBundle(params: {
  readonly ctx: SideRunContext;
  readonly slot: RunSlot | undefined;
  readonly baseRunId: string;
  readonly replayId: string;
  readonly runTitle: string;
  readonly viewport: { width: number; height: number };
  readonly sideOutput: string;
  readonly harPath: string;
  readonly tracks: Awaited<ReturnType<RecorderSession['stop']>>;
  readonly rawSteps: readonly EpochStep[];
  readonly stepEndEpochs: ReadonlyArray<{ label: string; epoch: number }>;
  readonly expectCtrl: ReturnType<typeof createCaseExpect>;
  readonly warnings: readonly string[];
}): Promise<SideRunResult> {
  const { ctx, slot, baseRunId, replayId, runTitle, viewport, sideOutput, harPath, tracks, rawSteps, stepEndEpochs, expectCtrl, warnings } =
    params;
  const { item, target, options, suiteId, redaction, suiteSync } = ctx;
  const har = harSince(JSON.parse(await readFile(harPath, 'utf8')), tracks.origin);
  const profile = options.profile ?? ctx.spec.profile;
  let bundle = buildAgentBundle({
    id: replayId,
    title: runTitle,
    url: target.origin,
    viewport,
    tracks,
    har,
    steps: rawSteps,
    network: options.network ?? 'headers',
    bodiesRecorded: options.network === 'bodies',
    performance: options.performance ?? true,
    video: options.video,
    ...(options.tags.length ? { tags: options.tags } : {}),
    ...(profile ? { profile } : {}),
    ...(options.people.length ? { people: options.people } : {}),
    ...(options.privacy ? { privacy: options.privacy } : {}),
    ...(redaction ? { redaction } : {}),
    ...(suiteSync || options.suiteId ? { suiteRun: { suiteId, runId: slot?.runId ?? baseRunId } } : {}),
  });
  bundle = sanitizeReplayBundle(bundle, redaction, { keepVisibleInputs: inputsVisible(options.privacy) });
  const replayPath = join(sideOutput, 'replay.json');
  await writeFile(replayPath, `${JSON.stringify(bundle)}\n`);

  const stepEnds: StepEndMark[] = stepEndEpochs.map((mark) => ({ label: mark.label, at: Math.max(0, mark.epoch - tracks.origin) }));
  const pending = expectCtrl.getPending();
  const checks = [...expectCtrl.getLiveResults(), ...evaluateBundleChecks(bundle, pending, stepEnds)];
  const computed = computeVerdict(checks);
  const measure = measureFromChecks(checks);
  const focus = focusMarkersFromChecks(pending);

  let uploadedUrl: string | undefined;
  if (suiteSync && slot) {
    const finished = await suiteSync.finishRun({
      runId: slot.runId,
      title: runTitle,
      group: item.title,
      target: target.name,
      status: computed.verdict,
      checks,
      bundle,
      outputDir: sideOutput,
      ...(focus.length ? { focus } : {}),
      ...(measure ? { measure: measure.measure, measureMs: measure.measureMs } : {}),
      ...(computed.reason ? { error: computed.reason } : {}),
    });
    uploadedUrl = finished.replayUrl;
  }

  return {
    side: target.name,
    origin: sanitizeUrl(target.origin, redaction),
    verdict: computed.verdict,
    replayId,
    replayPath,
    ...(uploadedUrl ? { replayUrl: uploadedUrl } : {}),
    duration: bundle.meta.duration,
    steps: bundle.steps.length,
    checks,
    warnings,
    ...(computed.reason ? { error: computed.reason } : {}),
  };
}

function createCaseContext(params: {
  readonly setupCtx: SetupContext;
  readonly setupData: unknown;
  readonly expectCtrl: ReturnType<typeof createCaseExpect>;
  readonly barrier: StepBarrier;
  readonly side: string;
  readonly recorder: RecorderSession;
  readonly rawPage: Page;
  readonly sideOutput: string;
  readonly rawSteps: EpochStep[];
  readonly stepEndEpochs: Array<{ label: string; epoch: number }>;
}): CaseContext {
  const { setupCtx, setupData, expectCtrl, barrier, side, recorder, rawPage, sideOutput, rawSteps, stepEndEpochs } = params;
  let stepIndex = 0;
  return {
    ...setupCtx,
    data: setupData,
    expect: expectCtrl.expect,
    step: async <T>(label: string, fn: () => Promise<T>): Promise<T> => {
      const index = stepIndex;
      stepIndex += 1;
      await barrier.arrive(index, side, label);
      await recorder.flush();
      rawSteps.push({ epoch: Date.now(), kind: 'step', label });
      const result = await fn();
      stepEndEpochs.push({ label, epoch: Date.now() });
      await recorder.flush();
      return result;
    },
    shot: async (name: string) => {
      const safe = slugId(name);
      const shotsDir = join(sideOutput, 'shots');
      await mkdir(shotsDir, { recursive: true });
      await recorder.flush();
      rawSteps.push({ epoch: Date.now(), kind: 'shot', label: name });
      await rawPage.screenshot({ path: join(shotsDir, `${safe}.png`), type: 'png' });
      await recorder.flush();
    },
  };
}

async function beginSuiteSlot(ctx: SideRunContext, baseRunId: string, runTitle: string): Promise<RunSlot | undefined> {
  if (!ctx.suiteSync) return undefined;
  return ctx.suiteSync.beginRun({
    baseRunId,
    title: runTitle,
    group: ctx.item.title,
    target: ctx.target.name,
    retry: ctx.options.only.length > 0 || ctx.options.rerecord,
  });
}

/** Records one side of one case, coordinating lockstep barriers, checks, redaction and optional suite upload. */
export async function runSingleSide(ctx: SideRunContext): Promise<SideRunResult> {
  const { item, target, options, suiteId, states, barrier, redaction, suiteSync } = ctx;
  const baseRunId = ctx.singleSide ? item.id : `${item.id}-${target.name}`;
  const runTitle = ctx.singleSide ? item.title : `${item.title} (${target.name})`;
  const slot = await beginSuiteSlot(ctx, baseRunId, runTitle);
  if (slot?.skip) {
    return {
      side: target.name,
      origin: target.origin,
      verdict: 'passed',
      skipped: true,
      replayId: slot.replayId,
      ...(slot.existingReplayUrl ? { replayUrl: slot.existingReplayUrl } : {}),
      steps: 0,
      checks: [],
      warnings: [],
    };
  }

  const replayId = slot?.replayId ?? replayIdFor(suiteId, baseRunId);
  const sideOutput = join(ctx.outputRoot, item.id, target.name);
  const scratch = await mkdtemp(join(tmpdir(), 'replays-script-'));
  const harPath = join(scratch, 'session.har');
  const videoDir = options.video ? join(scratch, 'video') : undefined;
  if (videoDir) await mkdir(videoDir, { recursive: true });
  await mkdir(sideOutput, { recursive: true });

  const viewport = resolveViewport(item, options.viewport);
  const state = stateFor(states, target.name);
  const warnings: string[] = [];
  const secondaries: SecondarySession[] = [];
  const rawSteps: EpochStep[] = [];
  const stepEndEpochs: Array<{ label: string; epoch: number }> = [];
  const expectCtrl = createCaseExpect();

  let browserContext: BrowserContext | undefined;
  let openPage: Page | undefined;
  let recorder: RecorderSession | undefined;
  let setupData: unknown;
  let leftBarrier = false;
  const leaveBarrier = (error?: unknown) => {
    if (leftBarrier) return;
    leftBarrier = true;
    barrier.leave(target.name, error);
  };

  try {
    browserContext = await ctx.browser.newContext({
      viewport,
      recordHar: { path: harPath, content: options.network === 'bodies' ? 'embed' : 'omit', mode: 'full' },
      ...(videoDir ? { recordVideo: { dir: videoDir, size: viewport } } : {}),
      ...(state ? { storageState: state } : {}),
    });
    const rawPage = await browserContext.newPage();
    openPage = rawPage;
    const page = guardWaitForTimeout(rawPage, (warning) => warnings.push(warning));
    const setupCtx = buildSetupContext(ctx, page, viewport, { warnings, secondaries });

    setupData = await item.setup?.(setupCtx);
    await barrier.sync('start', target.name);

    recorder = await RecorderSession.start(cdpLike(await browserContext.newCDPSession(rawPage)), {
      ...(redaction ? { redaction } : {}),
      ...(options.privacy ? { privacy: options.privacy } : {}),
      ...(options.hide.length ? { hide: options.hide } : {}),
      ...(page.url() !== 'about:blank' ? { joinCurrentPage: true } : {}),
    });

    const caseCtx = createCaseContext({
      setupCtx,
      setupData,
      expectCtrl,
      barrier,
      side: target.name,
      recorder,
      rawPage,
      sideOutput,
      rawSteps,
      stepEndEpochs,
    });
    await item.run(caseCtx);
    leaveBarrier();

    await recorder.flush();
    const tracks = await recorder.stop(Date.now());
    recorder = undefined;

    const video = rawPage.video();
    await browserContext.close();
    browserContext = undefined;
    if (options.video && video && ctx.ffmpeg) {
      await writeVideoFile(ctx.ffmpeg, await video.path(), join(sideOutput, 'session.mp4'));
    }

    return await finalizeSideBundle({
      ctx,
      slot,
      baseRunId,
      replayId,
      runTitle,
      viewport,
      sideOutput,
      harPath,
      tracks,
      rawSteps,
      stepEndEpochs,
      expectCtrl,
      warnings,
    });
  } catch (error) {
    leaveBarrier(error);
    const reason = firstErrorLine(error, states.secrets, redaction);
    // why: a screenshot of where the side stopped is the quickest way to see why a step timed out.
    await openPage?.screenshot({ path: join(sideOutput, 'failure.png'), timeout: 10_000 }).catch(() => undefined);
    const checks = expectCtrl.getLiveResults();
    if (suiteSync && slot) {
      await suiteSync
        .finishRun({ runId: slot.runId, title: runTitle, group: item.title, target: target.name, status: 'failed', checks, error: reason })
        .catch(() => undefined);
    }
    return {
      side: target.name,
      origin: sanitizeUrl(target.origin, redaction),
      verdict: 'failed',
      steps: rawSteps.length,
      checks,
      warnings,
      error: reason,
    };
  } finally {
    recorder?.dispose();
    for (const secondary of secondaries) await secondary.close();
    await browserContext?.close().catch(() => undefined);
    await runCleanup(ctx, viewport, setupData, warnings);
    await rm(scratch, { recursive: true, force: true }).catch(() => undefined);
  }
}
