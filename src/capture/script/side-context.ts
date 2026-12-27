import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Browser, Page } from 'playwright-core';

import type { RedactionRules } from '../../shared/redaction.ts';
import { assertReplayId } from '../../shared/replay.ts';
import type { EpochStep } from '../agent-bundle.ts';
import { assertCaptureUrl } from '../capture-steps.ts';
import { parseViewport } from '../capture.ts';
import { readStateFile } from '../drivers/storage-state.ts';
import { sanitizeUrl } from '../sanitize.ts';
import type { RecorderSession } from '../session.ts';
import type { StepBarrier } from './barrier.ts';
import type { createCaseExpect } from './checks.ts';
import { extractStateSecrets, redactOutputText } from './redact.ts';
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

export type HelperFactory = (page: Page, origin: string) => Record<string, unknown>;

export interface StepEpochRecord {
  readonly label: string;
  readonly startEpoch: number;
  readonly epoch: number;
  readonly barrierWaitMs: number;
}

export interface StateStore {
  readonly defaultState?: string;
  readonly named: Readonly<Record<string, string>>;
  readonly secrets: readonly string[];
  addSecrets(values: readonly string[]): void;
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
  readonly slot?: RunSlot;
  readonly slotResolved?: boolean;
  readonly redaction?: RedactionRules;
  readonly ffmpeg?: string;
  readonly suiteSync?: SuiteSync;
  readonly helperFactory?: HelperFactory;
}

/** Creates a mutable secret-aware store of Playwright storage state files, keeping secrets sorted longest-first. */
export function createStateStore(
  init: {
    readonly defaultState?: string;
    readonly named?: Readonly<Record<string, string>>;
    readonly secrets?: readonly string[];
  } = {},
): StateStore {
  const known = new Set<string>();
  const secrets: string[] = [];
  const addSecrets = (values: readonly string[]) => {
    let changed = false;
    for (const value of values) {
      if (known.has(value)) continue;
      known.add(value);
      changed = true;
    }
    if (!changed) return;
    const sorted = [...known].sort((a, b) => b.length - a.length);
    secrets.splice(0, secrets.length, ...sorted);
  };
  if (init.secrets?.length) addSecrets(init.secrets);
  return {
    ...(init.defaultState ? { defaultState: init.defaultState } : {}),
    named: init.named ?? {},
    secrets,
    addSecrets,
  };
}

/** Validates a Playwright storage state file and registers its cookies and sensitive localStorage values for redaction. */
export async function loadStateFileSecrets(path: string, store: StateStore): Promise<string> {
  const verified = await readStateFile(path);
  const parsed: unknown = JSON.parse(await readFile(verified, 'utf8'));
  store.addSecrets(extractStateSecrets(parsed));
  return verified;
}

/** Computes the run id and display title for one side of a case, keeping `${id}-${side}` for multi-side runs. */
export function sideIdentity(
  item: Pick<RecordingCase, 'id' | 'title'>,
  target: SideTarget,
  singleSide: boolean,
): { readonly baseRunId: string; readonly runTitle: string } {
  return {
    baseRunId: singleSide ? item.id : `${item.id}-${target.name}`,
    runTitle: singleSide ? item.title : `${item.title} (${target.name})`,
  };
}

export type SideSlotOutcome =
  | { readonly kind: 'skipped'; readonly result: SideRunResult }
  | { readonly kind: 'failed'; readonly result: SideRunResult }
  | { readonly kind: 'ready'; readonly slot?: RunSlot; readonly baseRunId: string; readonly runTitle: string };

/** Resolves a side's suite run slot before constructing the lockstep barrier, catching any `beginRun` failure per side. */
export async function beginSideSlot(params: {
  readonly item: RecordingCase;
  readonly target: SideTarget;
  readonly singleSide: boolean;
  readonly retry: boolean;
  readonly suiteSync?: SuiteSync;
  readonly states: StateStore;
  readonly redaction?: RedactionRules;
}): Promise<SideSlotOutcome> {
  const { item, target, singleSide, retry, suiteSync, states, redaction } = params;
  const { baseRunId, runTitle } = sideIdentity(item, target, singleSide);
  if (!suiteSync) return { kind: 'ready', baseRunId, runTitle };
  try {
    const slot = await suiteSync.beginRun({ baseRunId, title: runTitle, group: item.title, target: target.name, retry });
    if (slot.skip) {
      return {
        kind: 'skipped',
        result: {
          side: target.name,
          origin: sanitizeUrl(target.origin, redaction),
          verdict: 'passed',
          skipped: true,
          replayId: slot.replayId,
          ...(slot.existingReplayUrl ? { replayUrl: slot.existingReplayUrl } : {}),
          steps: 0,
          checks: [],
          warnings: [],
        },
      };
    }
    return { kind: 'ready', slot, baseRunId, runTitle };
  } catch (error) {
    return {
      kind: 'failed',
      result: {
        side: target.name,
        origin: sanitizeUrl(target.origin, redaction),
        verdict: 'failed',
        steps: 0,
        checks: [],
        warnings: [],
        error: firstErrorLine(error, states.secrets, redaction),
      },
    };
  }
}

export function slugId(value: string): string {
  const cleaned = value
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  return assertReplayId(cleaned || 'recording');
}

export function stateFor(store: StateStore, side: string, sessionName?: string): string | undefined {
  if (sessionName) return store.named[`${side}:${sessionName}`] ?? store.named[sessionName] ?? store.defaultState;
  return store.named[side] ?? store.defaultState;
}

export function resolveViewport(item: RecordingCase, fallback: { readonly width: number; readonly height: number }) {
  if (!item.viewport) return { width: fallback.width, height: fallback.height };
  return typeof item.viewport === 'string' ? parseViewport(item.viewport) : { width: item.viewport.width, height: item.viewport.height };
}

export function firstErrorLine(error: unknown, secrets: readonly string[], redaction?: RedactionRules): string {
  const raw = (error instanceof Error ? error.message : String(error)).split('\n')[0]?.trim() ?? 'unknown error';
  return redactOutputText(raw.slice(0, 300), secrets, redaction);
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
    const state = opts.state ? await loadStateFileSecrets(opts.state, ctx.states) : stateFor(ctx.states, ctx.target.name, name);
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
        await secondaryContext.close().catch(() => null);
      },
    };
    opened.push(secondary);
    return secondary;
  };
}

export function buildSetupContext(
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

export async function runCleanup(
  ctx: SideRunContext,
  viewport: { width: number; height: number },
  setupData: unknown,
  warnings: string[],
): Promise<void> {
  if (!ctx.item.cleanup) return;
  const secondaries: SecondarySession[] = [];
  const state = stateFor(ctx.states, ctx.target.name);
  // why: running cleanup in a separate unrecorded context guarantees cleanup traffic never enters the recorded HAR.
  const cleanupContext = await ctx.browser.newContext({ viewport, ...(state ? { storageState: state } : {}) }).catch(() => null);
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
    await cleanupContext.close().catch(() => null);
  }
}

export function createCaseContext(params: {
  readonly setupCtx: SetupContext;
  readonly setupData: unknown;
  readonly expectCtrl: ReturnType<typeof createCaseExpect>;
  readonly barrier: StepBarrier;
  readonly side: string;
  readonly recorder: RecorderSession;
  readonly rawPage: Page;
  readonly sideOutput: string;
  readonly rawSteps: EpochStep[];
  readonly stepEndEpochs: StepEpochRecord[];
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
      const barrierStart = Date.now();
      await barrier.arrive(index, side, label);
      const barrierWaitMs = Math.max(0, Date.now() - barrierStart);
      await recorder.flush();
      const startEpoch = Date.now();
      rawSteps.push({ epoch: startEpoch, kind: 'step', label });
      const result = await fn();
      stepEndEpochs.push({ label, startEpoch, epoch: Date.now(), barrierWaitMs });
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
