import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import type { BrowserContext, Page } from 'playwright-core';

import type { ReplayBundle } from '../../shared/replay.ts';
import { isRecord } from '../../shared/validate.ts';
import { replayIdFor } from '../../suite/record.ts';
import { buildAgentBundle, type EpochStep } from '../agent-bundle.ts';
import { inputsVisible } from '../capture-privacy.ts';
import { cdpLike } from '../drivers/playwright.ts';
import { sanitizeReplayBundle, sanitizeUrl } from '../sanitize.ts';
import { RecorderSession, type RecordedTracks } from '../session.ts';
import {
  computeVerdict,
  createCaseExpect,
  evaluateBundleChecks,
  focusMarkersFromChecks,
  measureFromChecks,
  type StepEndMark,
} from './checks.ts';
import { redactCheck, redactOutputText } from './redact.ts';
import {
  beginSideSlot,
  buildSetupContext,
  createCaseContext,
  firstErrorLine,
  resolveViewport,
  runCleanup,
  sideIdentity,
  stateFor,
  type SideRunContext,
  type StepEpochRecord,
} from './side-context.ts';
import type { RunSlot } from './suite-sync.ts';
import type { CheckResult, SecondarySession, SetupContext, SideRunResult } from './types.ts';
import { guardWaitForTimeout } from './waits.ts';

export {
  beginSideSlot,
  createStateStore,
  loadStateFileSecrets,
  sideIdentity,
  slugId,
  type HelperFactory,
  type SideRunContext,
  type SideSlotOutcome,
  type StateStore,
} from './side-context.ts';

const execFileAsync = promisify(execFile);

/** Tracks mutable lifecycle state for one side of one case without mutating function parameters. */
class SideSession {
  readonly ctx: SideRunContext;
  readonly slot: RunSlot | undefined;
  readonly runId: string;
  readonly replayId: string;
  readonly runTitle: string;
  readonly viewport: { width: number; height: number };
  readonly sideOutput: string;
  readonly scratch: string;
  readonly harPath: string;
  readonly warnings: string[] = [];
  readonly secondaries: SecondarySession[] = [];
  readonly rawSteps: EpochStep[] = [];
  readonly stepEndEpochs: StepEpochRecord[] = [];
  readonly expectCtrl: ReturnType<typeof createCaseExpect>;
  browserContext?: BrowserContext;
  page?: Page;
  recorder?: RecorderSession;
  recordingStartedAt?: number;
  setupData?: unknown;
  left = false;

  constructor(params: {
    readonly ctx: SideRunContext;
    readonly slot: RunSlot | undefined;
    readonly baseRunId: string;
    readonly runTitle: string;
    readonly sideOutput: string;
    readonly scratch: string;
  }) {
    this.ctx = params.ctx;
    this.slot = params.slot;
    this.runId = params.slot?.runId ?? params.baseRunId;
    this.replayId = params.slot?.replayId ?? replayIdFor(params.ctx.suiteId, params.baseRunId);
    this.runTitle = params.runTitle;
    this.viewport = resolveViewport(params.ctx.item, params.ctx.options.viewport);
    this.sideOutput = params.sideOutput;
    this.scratch = params.scratch;
    this.harPath = join(params.scratch, 'session.har');
    this.expectCtrl = createCaseExpect({
      ownsPage: (candidate) =>
        candidate === this.page ||
        (this.browserContext?.pages().some((page) => page === candidate) ?? false) ||
        this.secondaries.some((secondary) => secondary.context.pages().some((page) => page === candidate)),
    });
  }

  leave(error?: unknown): void {
    if (this.left) return;
    this.left = true;
    this.ctx.barrier.leave(this.ctx.target.name, error);
  }

  async open(
    videoDir: string | undefined,
  ): Promise<{ readonly page: Page; readonly rawPage: Page; readonly browserContext: BrowserContext; readonly setupCtx: SetupContext }> {
    const storageState = stateFor(this.ctx.states, this.ctx.target.name);
    const browserContext = await this.ctx.browser.newContext({
      viewport: this.viewport,
      recordHar: { path: this.harPath, content: this.ctx.options.network === 'bodies' ? 'embed' : 'omit', mode: 'full' },
      ...(videoDir ? { recordVideo: { dir: videoDir, size: this.viewport } } : {}),
      ...(storageState ? { storageState } : {}),
    });
    this.browserContext = browserContext;
    const rawPage = await browserContext.newPage();
    this.page = rawPage;
    const page = guardWaitForTimeout(rawPage, (warning) => this.warnings.push(warning));
    return {
      page,
      rawPage,
      browserContext,
      setupCtx: buildSetupContext(this.ctx, page, this.viewport, { warnings: this.warnings, secondaries: this.secondaries }),
    };
  }

  async record(videoDir: string | undefined): Promise<RecordedTracks> {
    const { options, redaction, target, item } = this.ctx;
    const { page, rawPage, browserContext, setupCtx } = await this.open(videoDir);
    this.setupData = await item.setup?.(setupCtx);
    await this.ctx.barrier.sync('start', target.name);
    this.recordingStartedAt = Date.now();
    const recorder = await RecorderSession.start(cdpLike(await browserContext.newCDPSession(rawPage)), {
      ...(redaction ? { redaction } : {}),
      ...(options.privacy ? { privacy: options.privacy } : {}),
      ...(options.hide.length ? { hide: options.hide } : {}),
      ...(page.url() === 'about:blank' ? {} : { joinCurrentPage: true }),
    });
    this.recorder = recorder;
    await item.run(
      createCaseContext({
        setupCtx,
        setupData: this.setupData,
        expectCtrl: this.expectCtrl,
        barrier: this.ctx.barrier,
        side: target.name,
        recorder,
        rawPage,
        sideOutput: this.sideOutput,
        rawSteps: this.rawSteps,
        stepEndEpochs: this.stepEndEpochs,
      }),
    );
    this.leave();
    await recorder.flush();
    const tracks = await recorder.stop(Date.now());
    delete this.recorder;
    return tracks;
  }

  async closeRecording(): Promise<void> {
    const video = this.page?.video();
    await this.browserContext?.close();
    delete this.browserContext;
    const { ffmpeg, options } = this.ctx;
    if (!options.video || !video || !ffmpeg) return;
    const args = ['-y', '-loglevel', 'error', '-i', await video.path(), '-movflags', '+faststart', '-pix_fmt', 'yuv420p'];
    await execFileAsync(ffmpeg, [...args, join(this.sideOutput, 'session.mp4')]);
  }

  async dispose(): Promise<void> {
    this.recorder?.dispose();
    for (const secondary of this.secondaries) await secondary.close().catch(() => null);
    await this.browserContext?.close().catch(() => null);
    await runCleanup(this.ctx, this.viewport, this.setupData, this.warnings).catch(() => null);
    await rm(this.scratch, { recursive: true, force: true }).catch(() => null);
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

async function buildSideBundle(state: SideSession, tracks: RecordedTracks): Promise<ReplayBundle> {
  const { ctx, replayId, runTitle, viewport, harPath, rawSteps, runId } = state;
  const { options, redaction } = ctx;
  const profile = options.profile ?? ctx.spec.profile;
  const linked = ctx.suiteSync !== undefined || options.suiteId !== undefined;
  const bundle = buildAgentBundle({
    id: replayId,
    title: redactOutputText(runTitle, ctx.states.secrets, redaction),
    url: ctx.target.origin,
    viewport,
    tracks,
    har: harSince(JSON.parse(await readFile(harPath, 'utf8')), state.recordingStartedAt ?? tracks.origin),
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
    ...(linked ? { suiteRun: { suiteId: ctx.suiteId, runId } } : {}),
  });
  return sanitizeReplayBundle(bundle, redaction, { keepVisibleInputs: inputsVisible(options.privacy) });
}

async function uploadSide(state: SideSession, bundle: ReplayBundle, checks: CheckResult[]): Promise<string | undefined> {
  const { ctx, slot } = state;
  if (!ctx.suiteSync || !slot) return undefined;
  const redact = (text: string) => redactOutputText(text, ctx.states.secrets, ctx.redaction);
  const cleanChecks = checks.map((check) => redactCheck(check, ctx.states.secrets, ctx.redaction));
  const computed = computeVerdict(cleanChecks);
  const measure = measureFromChecks(cleanChecks);
  const focus = focusMarkersFromChecks(state.expectCtrl.getPending()).map((marker) => ({
    ...marker,
    match: redact(marker.match),
    ...(marker.note ? { note: redact(marker.note) } : {}),
  }));
  const finished = await ctx.suiteSync.finishRun({
    runId: slot.runId,
    title: redact(state.runTitle),
    group: redact(ctx.item.title),
    target: ctx.target.name,
    status: computed.verdict,
    checks: cleanChecks,
    bundle,
    outputDir: state.sideOutput,
    redact,
    ...(focus.length ? { focus } : {}),
    ...(measure ? { measure: redact(measure.measure), measureMs: measure.measureMs } : {}),
    ...(computed.reason ? { error: redact(computed.reason) } : {}),
  });
  return finished.replayUrl;
}

async function finishSide(state: SideSession, tracks: RecordedTracks): Promise<SideRunResult> {
  const bundle = await buildSideBundle(state, tracks);
  const replayPath = join(state.sideOutput, 'replay.json');
  await writeFile(replayPath, `${JSON.stringify(bundle)}\n`);
  const stepEnds: StepEndMark[] = state.stepEndEpochs.map((mark) => ({
    label: mark.label,
    at: Math.max(0, mark.epoch - tracks.origin),
    startAt: mark.startEpoch - tracks.origin,
    endAt: mark.epoch - tracks.origin,
    barrierWaitMs: mark.barrierWaitMs,
  }));
  const rawChecks = [...state.expectCtrl.getLiveResults(), ...evaluateBundleChecks(bundle, state.expectCtrl.getPending(), stepEnds)];
  const checks = rawChecks.map((check) => redactCheck(check, state.ctx.states.secrets, state.ctx.redaction));
  const computed = computeVerdict(checks);
  const replayUrl = await uploadSide(state, bundle, checks);
  return {
    side: state.ctx.target.name,
    origin: sanitizeUrl(state.ctx.target.origin, state.ctx.redaction),
    verdict: computed.verdict,
    replayId: state.replayId,
    replayPath,
    ...(replayUrl ? { replayUrl } : {}),
    duration: bundle.meta.duration,
    steps: bundle.steps.length,
    checks,
    warnings: state.warnings,
    ...(computed.reason ? { error: redactOutputText(computed.reason, state.ctx.states.secrets, state.ctx.redaction) } : {}),
  };
}

async function failSide(state: SideSession, error: unknown): Promise<SideRunResult> {
  const { ctx, slot } = state;
  state.leave(error);
  const redact = (text: string) => redactOutputText(text, ctx.states.secrets, ctx.redaction);
  const reason = firstErrorLine(error, ctx.states.secrets, ctx.redaction);
  // why: a screenshot of where the side stopped is the quickest way to see why a step timed out.
  await state.page?.screenshot({ path: join(state.sideOutput, 'failure.png'), timeout: 10_000 }).catch(() => null);
  const checks = state.expectCtrl.getLiveResults().map((check) => redactCheck(check, ctx.states.secrets, ctx.redaction));
  if (ctx.suiteSync && slot) {
    await ctx.suiteSync
      .finishRun({
        runId: slot.runId,
        title: redact(state.runTitle),
        group: redact(ctx.item.title),
        target: ctx.target.name,
        status: 'failed',
        checks,
        error: reason,
        redact,
      })
      .catch(() => null);
  }
  const origin = sanitizeUrl(ctx.target.origin, ctx.redaction);
  return {
    side: ctx.target.name,
    origin,
    verdict: 'failed',
    steps: state.rawSteps.length,
    checks,
    warnings: state.warnings,
    error: reason,
  };
}

async function prepareSide(ctx: SideRunContext, slot: RunSlot | undefined, baseRunId: string, runTitle: string): Promise<SideSession> {
  const sideOutput = join(ctx.outputRoot, ctx.item.id, ctx.target.name);
  await mkdir(sideOutput, { recursive: true });
  const scratch = await mkdtemp(join(tmpdir(), 'replays-script-'));
  return new SideSession({ ctx, slot, baseRunId, runTitle, sideOutput, scratch });
}

async function failBeforeState(ctx: SideRunContext, slot: RunSlot | undefined, runTitle: string, error: unknown): Promise<SideRunResult> {
  ctx.barrier.leave(ctx.target.name, error);
  const redact = (text: string) => redactOutputText(text, ctx.states.secrets, ctx.redaction);
  const reason = firstErrorLine(error, ctx.states.secrets, ctx.redaction);
  if (ctx.suiteSync && slot) {
    await ctx.suiteSync
      .finishRun({
        runId: slot.runId,
        title: redact(runTitle),
        group: redact(ctx.item.title),
        target: ctx.target.name,
        status: 'failed',
        checks: [],
        error: reason,
        redact,
      })
      .catch(() => null);
  }
  return {
    side: ctx.target.name,
    origin: sanitizeUrl(ctx.target.origin, ctx.redaction),
    verdict: 'failed',
    steps: 0,
    checks: [],
    warnings: [],
    error: reason,
  };
}

/** Records one side of one case, coordinating lockstep barriers, checks, redaction and optional suite upload. */
export async function runSingleSide(ctx: SideRunContext): Promise<SideRunResult> {
  const { item, target } = ctx;
  const { baseRunId, runTitle } = sideIdentity(item, target, ctx.singleSide);
  let slot = ctx.slot;
  if (!ctx.slotResolved) {
    const retry = ctx.options.only.length > 0 || ctx.options.rerecord;
    const outcome = await beginSideSlot({
      item,
      target,
      singleSide: ctx.singleSide,
      retry,
      states: ctx.states,
      ...(ctx.suiteSync ? { suiteSync: ctx.suiteSync } : {}),
      ...(ctx.redaction ? { redaction: ctx.redaction } : {}),
    });
    if (outcome.kind === 'skipped' || outcome.kind === 'failed') {
      ctx.barrier.leave(target.name, outcome.kind === 'failed' ? new Error(outcome.result.error ?? 'beginRun failed') : undefined);
      return outcome.result;
    }
    slot = outcome.slot;
  }

  let state: SideSession;
  try {
    state = await prepareSide(ctx, slot, baseRunId, runTitle);
  } catch (error) {
    return failBeforeState(ctx, slot, runTitle, error);
  }

  try {
    const videoDir = ctx.options.video ? join(state.scratch, 'video') : undefined;
    if (videoDir) await mkdir(videoDir, { recursive: true });
    const tracks = await state.record(videoDir);
    await state.closeRecording();
    return await finishSide(state, tracks);
  } catch (error) {
    return await failSide(state, error);
  } finally {
    await state.dispose();
  }
}
