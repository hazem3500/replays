import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Browser, Locator } from 'playwright-core';
import { afterEach, describe, expect, it } from 'vitest';

import { StepBarrier } from '../src/capture/script/barrier.ts';
import { runCaseSides } from '../src/capture/script/runner.ts';
import { createStateStore, runSingleSide } from '../src/capture/script/side-runner.ts';
import { formatRunSummary, type RunFinishInput, type SuiteSync } from '../src/capture/script/suite-sync.ts';
import type { RecordingCase, RecordingSpec, RunScriptOptions } from '../src/capture/script/types.ts';

const roots: string[] = [];

async function scratch(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'replays-rec-fixes-'));
  roots.push(root);
  return root;
}

function baseOptions(overrides: Partial<RunScriptOptions> = {}): RunScriptOptions {
  return {
    scriptPath: 'test.rec.ts',
    explicitSides: [],
    origins: {},
    only: [],
    sessionStates: {},
    viewport: { width: 1280, height: 720 },
    hide: [],
    video: false,
    headed: false,
    concurrency: 2,
    sources: [],
    tags: [],
    people: [],
    upload: false,
    login: false,
    rerecord: false,
    json: false,
    ...overrides,
  };
}

function makeLocator(page: unknown, readText: () => Promise<string | null>): Locator {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- why: minimal test double for Playwright Locator.
  return {
    textContent: readText,
    page: () => page,
    evaluate: () => Promise.resolve(null),
    waitFor: () => Promise.resolve(),
  } as unknown as Locator;
}

interface FakeHarEntry {
  startedDateTime: string;
  time: number;
  request: { method: string; url: string };
  response: { status: number };
}

function createFakeBrowser(config: { readonly harEntries?: () => FakeHarEntry[]; readonly eventTimestamps?: () => [number, number] } = {}) {
  let closed = false;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- why: minimal in-memory Playwright Browser double for unit tests.
  const browser = {
    newContext: (opts: { recordHar?: { path: string } } = {}) => {
      if (closed) return Promise.reject(new Error('browser already closed'));
      const pages: unknown[] = [];
      const harPath = opts.recordHar?.path;
      return Promise.resolve({
        newPage: () => {
          const page = {
            url: () => 'about:blank',
            goto: () => Promise.resolve(null),
            waitForTimeout: () => Promise.resolve(),
            screenshot: () => Promise.resolve(Buffer.from('')),
            video: () => null,
            locator: (selector: string) => makeLocator(page, () => Promise.resolve(selector)),
          };
          pages.push(page);
          return Promise.resolve(page);
        },
        pages: () => [...pages],
        newCDPSession: () => {
          let sent = false;
          return Promise.resolve({
            on: () => {},
            off: () => {},
            send: (method: string) => {
              if (method !== 'Runtime.evaluate' || sent) return Promise.resolve({});
              sent = true;
              const [first, second] = config.eventTimestamps?.() ?? [Date.now(), Date.now() + 50];
              return Promise.resolve({
                result: {
                  value: {
                    events: [
                      { type: 4, timestamp: first, data: {} },
                      { type: 2, timestamp: second, data: {} },
                    ],
                  },
                },
              });
            },
          });
        },
        close: async () => {
          if (harPath) await writeFile(harPath, JSON.stringify({ log: { entries: config.harEntries?.() ?? [] } }));
        },
      });
    },
    close: () => {
      closed = true;
      return Promise.resolve();
    },
  } as unknown as Browser;
  return {
    browser,
    close: () => {
      closed = true;
    },
    isClosed: () => closed,
  };
}

function makeSuiteSync(handlers: {
  readonly beginRun: (input: { baseRunId: string; target: string }) => Promise<{ runId: string; replayId: string; skip: boolean }>;
  readonly finishRun?: (input: RunFinishInput) => Promise<{ readonly replayUrl?: string }>;
}): SuiteSync {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- why: minimal SuiteSync test double for unit tests.
  return {
    url: 'https://replays.example.com/suites/s1',
    knownTargets: () => [],
    beginRun: handlers.beginRun,
    finishRun: handlers.finishRun ?? (() => Promise.resolve({})),
  } as unknown as SuiteSync;
}

describe('lockstep barrier and cleanup lifecycle', () => {
  afterEach(async () => {
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  });

  it('excludes skipped sides from the lockstep barrier so active peers do not hang', async () => {
    const outputRoot = await scratch();
    const item: RecordingCase = {
      id: 'skip-case',
      title: 'Skip case',
      async run(ctx) {
        await ctx.step('Open', async () => {
          await ctx.expect.text(ctx.page.locator('ok'), 'ok', { timeout: 50 });
        });
      },
    };
    const spec: RecordingSpec = {
      title: 'Suite',
      sides: { main: 'https://main.example.com', pr: 'https://pr.example.com' },
      cases: [item],
    };
    const suiteSync = makeSuiteSync({
      beginRun: ({ baseRunId, target }) => Promise.resolve({ runId: baseRunId, replayId: `rep-${target}`, skip: target === 'main' }),
    });
    const result = await runCaseSides({
      browser: createFakeBrowser().browser,
      spec,
      item,
      sides: [
        { name: 'main', origin: 'https://main.example.com' },
        { name: 'pr', origin: 'https://pr.example.com' },
      ],
      singleSide: false,
      options: baseOptions(),
      outputRoot,
      suiteId: 's1',
      states: createStateStore(),
      suiteSync,
      barrierTimeoutMs: 50,
    });
    expect(result.verdict).toBe('passed');
    expect(result.sides.map((side) => [side.side, side.verdict, side.skipped === true])).toEqual([
      ['main', 'passed', true],
      ['pr', 'passed', false],
    ]);
  });
});

describe('per-side setup failures and cleanup', () => {
  afterEach(async () => {
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  });

  it('catches beginRun and prepareSide errors per side and waits for peer cleanup before returning', async () => {
    const outputRoot = await scratch();
    const { browser, close, isClosed } = createFakeBrowser();
    let cleanupFinishedWhileOpen = false;
    const item: RecordingCase = {
      id: 'cleanup-case',
      title: 'Cleanup case',
      async run(ctx) {
        await ctx.step('Step 1', () => Promise.resolve());
      },
      async cleanup() {
        await new Promise((resolve) => setTimeout(resolve, 40));
        cleanupFinishedWhileOpen = !isClosed();
      },
    };
    const spec: RecordingSpec = { title: 'Suite', cases: [item] };
    const suiteSync = makeSuiteSync({
      beginRun: ({ baseRunId, target }) =>
        target === 'main'
          ? Promise.reject(new Error('server rejected beginRun'))
          : Promise.resolve({ runId: baseRunId, replayId: 'rep-pr', skip: false }),
    });
    const result = await runCaseSides({
      browser,
      spec,
      item,
      sides: [
        { name: 'main', origin: 'https://main.example.com' },
        { name: 'pr', origin: 'https://pr.example.com' },
      ],
      singleSide: false,
      options: baseOptions(),
      outputRoot,
      suiteId: 's1',
      states: createStateStore(),
      suiteSync,
      barrierTimeoutMs: 500,
    });
    close();
    expect(cleanupFinishedWhileOpen).toBe(true);
    expect(result.verdict).toBe('failed');
    expect(result.sides[0]).toMatchObject({ side: 'main', verdict: 'failed', error: 'server rejected beginRun' });

    const badViewportResult = await runSingleSide({
      browser: createFakeBrowser().browser,
      spec,
      item: { ...item, viewport: 'not-a-viewport' },
      target: { name: 'main', origin: 'https://main.example.com' },
      singleSide: true,
      options: baseOptions(),
      outputRoot,
      suiteId: 's1',
      states: createStateStore(),
      barrier: new StepBarrier(['main']),
    });
    expect(badViewportResult).toMatchObject({ side: 'main', verdict: 'failed' });
    expect(badViewportResult.error).toMatch(/viewport/i);
  });
});

describe('upload redaction and secondary state secrets', () => {
  it('redacts secrets in uploaded check summaries for both uploadSide and failSide', async () => {
    const outputRoot = await scratch();
    const secret = 'super-secret-cookie-999';
    const uploaded: Array<{ input: RunFinishInput; summary?: string }> = [];
    const { browser } = createFakeBrowser();
    const suiteSync = makeSuiteSync({
      beginRun: ({ baseRunId }) => Promise.resolve({ runId: baseRunId, replayId: 'rep-1', skip: false }),
      finishRun: (input) => {
        const summary = formatRunSummary(input.checks, input.error, input.redact);
        uploaded.push({ input, ...(summary ? { summary } : {}) });
        return Promise.resolve({});
      },
    });
    for (const shouldThrow of [false, true]) {
      const item: RecordingCase = {
        id: shouldThrow ? 'secret-throw' : 'secret-check',
        title: `Case with ${secret}`,
        async run(ctx) {
          await ctx.expect.text(ctx.page.locator(`leaked ${secret}`), 'expected-value', { timeout: 0, label: `label ${secret}` });
          if (shouldThrow) throw new Error(`boom ${secret}`);
        },
      };
      await runSingleSide({
        browser,
        spec: { title: 'Suite', cases: [item] },
        item,
        target: { name: 'main', origin: 'https://main.example.com' },
        singleSide: true,
        options: baseOptions(),
        outputRoot,
        suiteId: 's1',
        states: createStateStore({ secrets: [secret] }),
        barrier: new StepBarrier(['main']),
        suiteSync,
      });
    }
    expect(uploaded).toHaveLength(2);
    for (const entry of uploaded) {
      expect(JSON.stringify(entry)).not.toContain(secret);
      expect(entry.summary).toContain('[redacted]');
    }
  });

  it('registers session(name, { state }) secrets for redaction', async () => {
    const root = await scratch();
    const stateFile = join(root, 'session-b.json');
    await writeFile(
      stateFile,
      JSON.stringify({
        cookies: [{ name: 'sid', value: 'secondary-cookie-secret-42' }],
        origins: [{ origin: 'https://app.example.com', localStorage: [{ name: 'access_token', value: 'secondary-token-88' }] }],
      }),
    );
    const store = createStateStore();
    const item: RecordingCase = {
      id: 'session-secret',
      title: 'Secondary session secrets',
      async run(ctx) {
        await ctx.session('b', { state: stateFile });
        throw new Error('failed with secondary-cookie-secret-42 and secondary-token-88');
      },
    };
    const result = await runSingleSide({
      browser: createFakeBrowser().browser,
      spec: { title: 'Suite', cases: [item] },
      item,
      target: { name: 'main', origin: 'https://app.example.com' },
      singleSide: true,
      options: baseOptions(),
      outputRoot: root,
      suiteId: 's1',
      states: store,
      barrier: new StepBarrier(['main']),
    });
    expect(store.secrets).toContain('secondary-cookie-secret-42');
    expect(store.secrets).toContain('secondary-token-88');
    expect(result.error).not.toMatch(/secondary-cookie-secret-42|secondary-token-88/);
  });
});

describe('early Step 1 requests', () => {
  it('keeps Step 1 requests fired after recording start and before the first rrweb event', async () => {
    const root = await scratch();
    let setupAt = 0;
    let step1RequestAt = 0;
    let firstRrwebEventAt = 0;
    const { browser } = createFakeBrowser({
      eventTimestamps: () => [firstRrwebEventAt, firstRrwebEventAt + 50],
      harEntries: () => [
        {
          startedDateTime: new Date(setupAt).toISOString(),
          time: 10,
          request: { method: 'GET', url: 'https://app.example.com/api/setup' },
          response: { status: 200 },
        },
        {
          startedDateTime: new Date(step1RequestAt).toISOString(),
          time: 15,
          request: { method: 'GET', url: 'https://app.example.com/api/goals' },
          response: { status: 200 },
        },
      ],
    });
    const item: RecordingCase = {
      id: 'early-request',
      title: 'Early request',
      async setup() {
        setupAt = Date.now() - 200;
        await Promise.resolve();
      },
      async run(ctx) {
        await ctx.step('Open goals', async () => {
          await new Promise((resolve) => setTimeout(resolve, 10));
          step1RequestAt = Date.now();
          firstRrwebEventAt = step1RequestAt + 250;
          await new Promise((resolve) => setTimeout(resolve, 10));
        });
        ctx.expect.requests('GET */api/goals', { from: 'Open goals' }).count(1);
        ctx.expect.requests('GET */api/setup').count(0);
      },
    };
    const result = await runSingleSide({
      browser,
      spec: { title: 'Suite', cases: [item] },
      item,
      target: { name: 'main', origin: 'https://app.example.com' },
      singleSide: true,
      options: baseOptions(),
      outputRoot: root,
      suiteId: 's1',
      states: createStateStore(),
      barrier: new StepBarrier(['main']),
    });
    expect(result.verdict).toBe('passed');
    expect(result.checks.map((check) => [check.pattern, check.pass, check.actual])).toEqual([
      ['GET */api/goals', true, 1],
      ['GET */api/setup', true, 0],
    ]);
  });
});

describe('cross-step lockstep timing', () => {
  it('subtracts lockstep barrier wait from cross-step timing across fast and slow sides', async () => {
    const outputRoot = await scratch();
    const item: RecordingCase = {
      id: 'timing-skew',
      title: 'Timing skew',
      async run(ctx) {
        await ctx.step('Step 1', async () => {
          await new Promise((resolve) => setTimeout(resolve, ctx.side === 'main' ? 140 : 10));
        });
        await ctx.step('Step 2', () => Promise.resolve());
        ctx.expect.timing('Step 1', 'Step 2', { max: 90 });
      },
    };
    const result = await runCaseSides({
      browser: createFakeBrowser().browser,
      spec: { title: 'Suite', sides: { main: 'https://main.example.com', pr: 'https://pr.example.com' }, cases: [item] },
      item,
      sides: [
        { name: 'main', origin: 'https://main.example.com' },
        { name: 'pr', origin: 'https://pr.example.com' },
      ],
      singleSide: false,
      options: baseOptions(),
      outputRoot,
      suiteId: 's1',
      states: createStateStore(),
      barrierTimeoutMs: 2000,
    });
    const mainSide = result.sides.find((side) => side.side === 'main');
    const prSide = result.sides.find((side) => side.side === 'pr');
    expect(mainSide?.verdict).toBe('failed');
    expect(prSide?.verdict).toBe('passed');
    expect(Number(prSide?.checks[0]?.actual)).toBeLessThan(90);
  });
});
