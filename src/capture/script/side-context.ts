import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import type { Browser, Page } from 'playwright-core';

import type { RedactionRules } from '../../shared/redaction.ts';
import { assertReplayId } from '../../shared/replay.ts';
import type { EpochStep } from '../agent-bundle.ts';
import { assertCaptureUrl } from '../capture-steps.ts';
import { parseViewport } from '../capture.ts';
import { readStateFile } from '../drivers/storage-state.ts';
import type { RecorderSession } from '../session.ts';
import type { StepBarrier } from './barrier.ts';
import type { createCaseExpect } from './checks.ts';
import { redactOutputText } from './redact.ts';
import type { SuiteSync } from './suite-sync.ts';
import type { CaseContext, RecordingCase, RecordingSpec, RunScriptOptions, SecondarySession, SetupContext, SideTarget } from './types.ts';
import { guardWaitForTimeout, until } from './waits.ts';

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
