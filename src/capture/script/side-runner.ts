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
import {
  buildSetupContext,
  createCaseContext,
  firstErrorLine,
  resolveViewport,
  runCleanup,
  stateFor,
  type SideRunContext,
} from './side-context.ts';
import type { RunSlot } from './suite-sync.ts';
import type { CheckResult, SecondarySession, SetupContext, SideRunResult } from './types.ts';
import { guardWaitForTimeout } from './waits.ts';

export { slugId, type HelperFactory, type SideRunContext, type StateStore } from './side-context.ts';

const execFileAsync = promisify(execFile);

/** Everything one side of one case collects while it records. */
interface SideState {
  readonly ctx: SideRunContext;
  readonly slot: RunSlot | undefined;
  readonly runId: string;
  readonly replayId: string;
  readonly runTitle: string;
  readonly viewport: { width: number; height: number };
  readonly sideOutput: string;
  readonly scratch: string;
  readonly harPath: string;
  readonly warnings: string[];
  readonly secondaries: SecondarySession[];
  readonly rawSteps: EpochStep[];
  readonly stepEndEpochs: Array<{ label: string; epoch: number }>;
  readonly expectCtrl: ReturnType<typeof createCaseExpect>;
  browserContext?: BrowserContext;
  page?: Page;
  recorder?: RecorderSession;
  setupData?: unknown;
  left: boolean;
}

/** The HAR without the requests made before recording started (the case's setup), so checks and the replay skip them. */
export function harSince(har: unknown, origin: number): unknown {
  if (!isRecord(har) || !isRecord(har.log) || !Array.isArray(har.log.entries)) return har;
  const entries = har.log.entries.filter(
    (entry: unknown) => !isRecord(entry) || typeof entry.startedDateTime !== 'string' || Date.parse(entry.startedDateTime) >= origin,
  );
  return { ...har, log: { ...har.log, entries } };
}

function leave(state: SideState, error?: unknown): void {
  if (state.left) return;
  state.left = true;
  state.ctx.barrier.leave(state.ctx.target.name, error);
}

async function buildSideBundle(state: SideState, tracks: RecordedTracks): Promise<ReplayBundle> {
  const { ctx, replayId, runTitle, viewport, harPath, rawSteps, runId } = state;
  const { options, redaction } = ctx;
  const profile = options.profile ?? ctx.spec.profile;
  const linked = ctx.suiteSync !== undefined || options.suiteId !== undefined;
  const bundle = buildAgentBundle({
    id: replayId,
    title: runTitle,
    url: ctx.target.origin,
    viewport,
    tracks,
    har: harSince(JSON.parse(await readFile(harPath, 'utf8')), tracks.origin),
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

async function uploadSide(state: SideState, bundle: ReplayBundle, checks: CheckResult[]): Promise<string | undefined> {
  const { ctx, slot } = state;
  if (!ctx.suiteSync || !slot) return undefined;
  const computed = computeVerdict(checks);
  const measure = measureFromChecks(checks);
  const focus = focusMarkersFromChecks(state.expectCtrl.getPending());
  const finished = await ctx.suiteSync.finishRun({
    runId: slot.runId,
    title: state.runTitle,
    group: ctx.item.title,
    target: ctx.target.name,
    status: computed.verdict,
    checks,
    bundle,
    outputDir: state.sideOutput,
    ...(focus.length ? { focus } : {}),
    ...(measure ? { measure: measure.measure, measureMs: measure.measureMs } : {}),
    ...(computed.reason ? { error: computed.reason } : {}),
  });
  return finished.replayUrl;
}

async function finishSide(state: SideState, tracks: RecordedTracks): Promise<SideRunResult> {
  const bundle = await buildSideBundle(state, tracks);
  const replayPath = join(state.sideOutput, 'replay.json');
  await writeFile(replayPath, `${JSON.stringify(bundle)}\n`);
  const stepEnds: StepEndMark[] = state.stepEndEpochs.map((mark) => ({ label: mark.label, at: Math.max(0, mark.epoch - tracks.origin) }));
  const checks = [...state.expectCtrl.getLiveResults(), ...evaluateBundleChecks(bundle, state.expectCtrl.getPending(), stepEnds)];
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
    ...(computed.reason ? { error: computed.reason } : {}),
  };
}

interface OpenSide {
  readonly page: Page;
  readonly rawPage: Page;
  readonly browserContext: BrowserContext;
  readonly setupCtx: SetupContext;
}

async function openSide(state: SideState, videoDir: string | undefined): Promise<OpenSide> {
  const { ctx, viewport, harPath, warnings, secondaries } = state;
  const storageState = stateFor(ctx.states, ctx.target.name);
  const browserContext = await ctx.browser.newContext({
    viewport,
    recordHar: { path: harPath, content: ctx.options.network === 'bodies' ? 'embed' : 'omit', mode: 'full' },
    ...(videoDir ? { recordVideo: { dir: videoDir, size: viewport } } : {}),
    ...(storageState ? { storageState } : {}),
  });
  state.browserContext = browserContext;
  const rawPage = await browserContext.newPage();
  state.page = rawPage;
  const page = guardWaitForTimeout(rawPage, (warning) => warnings.push(warning));
  return { page, rawPage, browserContext, setupCtx: buildSetupContext(ctx, page, viewport, { warnings, secondaries }) };
}

/** Setup, then (in lockstep with the other sides) record the case's run and return the recorded tracks. */
async function recordSide(state: SideState, videoDir: string | undefined): Promise<RecordedTracks> {
  const { ctx } = state;
  const { options, redaction, target, item } = ctx;
  const { page, rawPage, browserContext, setupCtx } = await openSide(state, videoDir);
  state.setupData = await item.setup?.(setupCtx);
  await ctx.barrier.sync('start', target.name);
  const recorder = await RecorderSession.start(cdpLike(await browserContext.newCDPSession(rawPage)), {
    ...(redaction ? { redaction } : {}),
    ...(options.privacy ? { privacy: options.privacy } : {}),
    ...(options.hide.length ? { hide: options.hide } : {}),
    ...(page.url() === 'about:blank' ? {} : { joinCurrentPage: true }),
  });
  state.recorder = recorder;
  await item.run(
    createCaseContext({
      setupCtx,
      setupData: state.setupData,
      expectCtrl: state.expectCtrl,
      barrier: ctx.barrier,
      side: target.name,
      recorder,
      rawPage,
      sideOutput: state.sideOutput,
      rawSteps: state.rawSteps,
      stepEndEpochs: state.stepEndEpochs,
    }),
  );
  leave(state);
  await recorder.flush();
  const tracks = await recorder.stop(Date.now());
  delete state.recorder;
  return tracks;
}

async function closeRecording(state: SideState): Promise<void> {
  const video = state.page?.video();
  await state.browserContext?.close();
  delete state.browserContext;
  const { ffmpeg, options } = state.ctx;
  if (!options.video || !video || !ffmpeg) return;
  const args = ['-y', '-loglevel', 'error', '-i', await video.path(), '-movflags', '+faststart', '-pix_fmt', 'yuv420p'];
  await execFileAsync(ffmpeg, [...args, join(state.sideOutput, 'session.mp4')]);
}

async function failSide(state: SideState, error: unknown): Promise<SideRunResult> {
  const { ctx, slot } = state;
  leave(state, error);
  const reason = firstErrorLine(error, ctx.states.secrets, ctx.redaction);
  // why: a screenshot of where the side stopped is the quickest way to see why a step timed out.
  await state.page?.screenshot({ path: join(state.sideOutput, 'failure.png'), timeout: 10_000 }).catch(() => null);
  const checks = state.expectCtrl.getLiveResults();
  if (ctx.suiteSync && slot) {
    await ctx.suiteSync
      .finishRun({
        runId: slot.runId,
        title: state.runTitle,
        group: ctx.item.title,
        target: ctx.target.name,
        status: 'failed',
        checks,
        error: reason,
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

async function disposeSide(state: SideState): Promise<void> {
  state.recorder?.dispose();
  for (const secondary of state.secondaries) await secondary.close();
  await state.browserContext?.close().catch(() => null);
  await runCleanup(state.ctx, state.viewport, state.setupData, state.warnings);
  await rm(state.scratch, { recursive: true, force: true }).catch(() => null);
}

async function prepareSide(ctx: SideRunContext, slot: RunSlot | undefined, baseRunId: string, runTitle: string): Promise<SideState> {
  const sideOutput = join(ctx.outputRoot, ctx.item.id, ctx.target.name);
  await mkdir(sideOutput, { recursive: true });
  const scratch = await mkdtemp(join(tmpdir(), 'replays-script-'));
  return {
    ctx,
    slot,
    runId: slot?.runId ?? baseRunId,
    replayId: slot?.replayId ?? replayIdFor(ctx.suiteId, baseRunId),
    runTitle,
    viewport: resolveViewport(ctx.item, ctx.options.viewport),
    sideOutput,
    scratch,
    harPath: join(scratch, 'session.har'),
    warnings: [],
    secondaries: [],
    rawSteps: [],
    stepEndEpochs: [],
    expectCtrl: createCaseExpect(),
    left: false,
  };
}

function skippedSide(ctx: SideRunContext, slot: RunSlot): SideRunResult {
  return {
    side: ctx.target.name,
    origin: ctx.target.origin,
    verdict: 'passed',
    skipped: true,
    replayId: slot.replayId,
    ...(slot.existingReplayUrl ? { replayUrl: slot.existingReplayUrl } : {}),
    steps: 0,
    checks: [],
    warnings: [],
  };
}

/** Records one side of one case, coordinating lockstep barriers, checks, redaction and optional suite upload. */
export async function runSingleSide(ctx: SideRunContext): Promise<SideRunResult> {
  const { item, target } = ctx;
  const baseRunId = ctx.singleSide ? item.id : `${item.id}-${target.name}`;
  const runTitle = ctx.singleSide ? item.title : `${item.title} (${target.name})`;
  const retry = ctx.options.only.length > 0 || ctx.options.rerecord;
  const slot = await ctx.suiteSync?.beginRun({ baseRunId, title: runTitle, group: item.title, target: target.name, retry });
  if (slot?.skip) return skippedSide(ctx, slot);

  const state = await prepareSide(ctx, slot, baseRunId, runTitle);
  try {
    const videoDir = ctx.options.video ? join(state.scratch, 'video') : undefined;
    if (videoDir) await mkdir(videoDir, { recursive: true });
    const tracks = await recordSide(state, videoDir);
    await closeRecording(state);
    return await finishSide(state, tracks);
  } catch (error) {
    return await failSide(state, error);
  } finally {
    await disposeSide(state);
  }
}
