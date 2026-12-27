import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { StepBarrier } from '../src/capture/script/barrier.ts';
import {
  type CheckedBundle,
  computeVerdict,
  createCaseExpect,
  evaluateBundleChecks,
  focusMarkersFromChecks,
  measureFromChecks,
} from '../src/capture/script/checks.ts';
import { parseRunArgs } from '../src/capture/script/cli.ts';
import { loadRecordingScript, validateRecordingSpec } from '../src/capture/script/loader.ts';
import { extractStateSecrets, redactOutputText, sanitizeRunResult } from '../src/capture/script/redact.ts';
import { resolveSideTargets } from '../src/capture/script/runner.ts';
import { scheduleCases } from '../src/capture/script/scheduler.ts';
import { harSince } from '../src/capture/script/side-runner.ts';
import { resolveRunSlot } from '../src/capture/script/suite-sync.ts';
import type { CheckResult, RunScriptResult } from '../src/capture/script/types.ts';
import { guardWaitForTimeout, until } from '../src/capture/script/waits.ts';
import type { ReviewRunStatus } from '../src/shared/review-suite.ts';

const roots: string[] = [];

async function scratch() {
  const root = await mkdtemp(join(tmpdir(), 'replays-rec-'));
  roots.push(root);
  return root;
}

const run = () => Promise.resolve();

describe('recording script loader', () => {
  afterEach(async () => {
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  });

  it('loads a .rec.ts file with types and a default export', async () => {
    const root = await scratch();
    const file = join(root, 'goals.rec.ts');
    await writeFile(
      file,
      [
        "import type { RecordingSpec } from '../does-not-need-to-exist.ts';",
        'const spec: RecordingSpec = {',
        "  title: 'Goals',",
        "  sides: { main: 'https://main.example.com', pr: 'https://pr.example.com' },",
        "  cases: [{ id: 'live-rename', title: 'Rename arrives live', async run() {} }, { id: 'timed', title: 'Timed', timing: true, async run() {} }],",
        '};',
        'export default spec;',
      ].join('\n'),
    );
    const spec = await loadRecordingScript(file);
    expect(spec.title).toBe('Goals');
    expect(spec.cases.map((item) => item.id)).toEqual(['live-rename', 'timed']);
    expect(spec.cases[1]?.timing).toBe(true);
    expect(spec.sides).toEqual({ main: 'https://main.example.com', pr: 'https://pr.example.com' });
  });

  it('reports a missing file plainly', async () => {
    await expect(loadRecordingScript('/nonexistent/x.rec.ts')).rejects.toThrow(/cannot read recording script/);
  });

  it('refuses a typed verdict on the script or a case', () => {
    expect(() => validateRecordingSpec({ title: 'x', verdict: 'pass', cases: [{ id: 'a', title: 'a', run }] })).toThrow(/expect checks/);
    expect(() => validateRecordingSpec({ title: 'x', cases: [{ id: 'a', title: 'a', run, pass: true }] })).toThrow(/expect checks/);
  });

  it('rejects duplicate ids, bad ids and missing run functions', () => {
    expect(() =>
      validateRecordingSpec({
        title: 'x',
        cases: [
          { id: 'a', title: 'a', run },
          { id: 'a', title: 'b', run },
        ],
      }),
    ).toThrow(/duplicate case id/);
    expect(() => validateRecordingSpec({ title: 'x', cases: [{ id: 'bad id', title: 'a', run }] })).toThrow(/id must be/);
    expect(() => validateRecordingSpec({ title: 'x', cases: [{ id: 'a', title: 'a' }] })).toThrow(/run must be/);
    expect(() => validateRecordingSpec({ title: 'x', cases: [] })).toThrow(/non-empty array/);
  });
});

describe('lockstep barrier', () => {
  it('holds each side at a step until every side reaches it', async () => {
    const barrier = new StepBarrier(['main', 'pr'], 1000);
    const order: string[] = [];
    const main = barrier.arrive(0, 'main', 'Open goals').then(() => order.push('main passed'));
    await Promise.resolve();
    order.push('pr arriving');
    await barrier.arrive(0, 'pr', 'Open goals');
    await main;
    expect(order).toEqual(['pr arriving', 'main passed']);
  });

  it('aborts both sides when the step labels differ', async () => {
    const barrier = new StepBarrier(['main', 'pr'], 1000);
    const main = barrier.arrive(0, 'main', 'Open goals');
    await expect(barrier.arrive(0, 'pr', 'Open reports')).rejects.toThrow(/step mismatch/);
    await expect(main).rejects.toThrow(/step mismatch/);
  });

  it('aborts the waiting side when its peer fails', async () => {
    const barrier = new StepBarrier(['main', 'pr'], 1000);
    const main = barrier.arrive(1, 'main', 'Rename');
    barrier.leave('pr', new Error('selector not found'));
    await expect(main).rejects.toThrow(/side "pr" failed: selector not found/);
  });

  it('fails fast when a peer already finished without this step', async () => {
    const barrier = new StepBarrier(['main', 'pr'], 1000);
    barrier.leave('pr');
    await expect(barrier.arrive(0, 'main', 'Extra step')).rejects.toThrow(/finished before reaching "Extra step"/);
  });

  it('times out instead of deadlocking', async () => {
    const barrier = new StepBarrier(['main', 'pr'], 20);
    await expect(barrier.arrive(0, 'main', 'Open goals')).rejects.toThrow(/timed out after 20 ms waiting for pr/);
  });

  it('never waits with one side', async () => {
    await expect(new StepBarrier(['main']).arrive(0, 'main', 'x')).resolves.toBeUndefined();
  });
});

describe('case scheduler', () => {
  it('runs normal cases in parallel and timing cases alone, keeping result order', async () => {
    let active = 0;
    const seen: Array<{ id: string; active: number }> = [];
    const cases = [{ id: 'a' }, { id: 't', timing: true }, { id: 'b' }, { id: 'c' }];
    const results = await scheduleCases(cases, 3, async (item) => {
      active += 1;
      seen.push({ id: item.id, active });
      await new Promise((resolve) => setTimeout(resolve, 10));
      active -= 1;
      return item.id;
    });
    expect(results).toEqual(['a', 't', 'b', 'c']);
    expect(Math.max(...seen.filter((entry) => entry.id !== 't').map((entry) => entry.active))).toBe(3);
    expect(seen.find((entry) => entry.id === 't')?.active).toBe(1);
  });
});

function bundle(steps: Array<[string, number]>, network: Array<[string, string, number]>, duration = 10_000): CheckedBundle {
  return {
    meta: { duration },
    steps: steps.map(([label, at]) => ({ label, at })),
    network: network.map(([method, url, at]) => ({ method, url, at })),
  };
}

describe('checks', () => {
  const recorded = bundle(
    [
      ['Sign in', 0],
      ['Goals open in this tab', 1000],
      ['Rename in the other session', 3000],
    ],
    [
      ['GET', 'https://focus.example.com/api/v1/goals?workspace=1', 500],
      ['GET', 'https://focus.example.com/api/v1/goals?workspace=1', 2000],
      ['POST', 'https://focus.example.com/api/v1/goals/7', 3500],
      ['GET', 'https://focus.example.com/api/v1/goals/7', 3600],
    ],
  );

  it('counts requests with the viewer network matcher from a step on', () => {
    const ctrl = createCaseExpect();
    ctrl.expect.requests('GET */goals*', { from: 'Goals open in this tab' }).count(0);
    ctrl.expect.requests('GET */goals*', { from: 'Goals open in this tab' }).count({ max: 2 });
    ctrl.expect.requests('*/goals*').count({ min: 4, max: 4 });
    ctrl.expect.requests('POST */goals/*', { from: 'Goals open in this tab', to: 'Rename in the other session' }).count(0);
    const [zero, atMost, all, between] = evaluateBundleChecks(recorded, ctrl.getPending());
    expect(zero).toMatchObject({ pass: false, actual: 2, expected: '0' });
    expect(atMost).toMatchObject({ pass: true, actual: 2, expected: '<= 2' });
    expect(all).toMatchObject({ pass: true, actual: 4 });
    expect(between).toMatchObject({ pass: true, actual: 0 });
  });

  it('fails a count whose step was never recorded', () => {
    const ctrl = createCaseExpect();
    ctrl.expect.requests('*/goals*', { from: 'Missing' }).count(0);
    expect(evaluateBundleChecks(recorded, ctrl.getPending())[0]).toMatchObject({ pass: false, detail: 'step "Missing" was not recorded' });
  });

  it('validates count expectations', () => {
    const ctrl = createCaseExpect();
    expect(() => ctrl.expect.requests('*', {}).count(-1)).toThrow(/non-negative/);
    expect(() => ctrl.expect.requests('*', {}).count({})).toThrow(/min, max/);
    expect(() => ctrl.expect.requests('*', {}).count({ min: 3, max: 1 })).toThrow(/cannot exceed/);
  });

  it('measures timing between steps and within one step', () => {
    const ctrl = createCaseExpect();
    ctrl.expect.timing('Goals open in this tab', 'Rename in the other session', { max: 2500 });
    ctrl.expect.timing('Goals open in this tab', 'Rename in the other session', { max: 1000 });
    ctrl.expect.timing('Rename in the other session', 'Rename in the other session', { max: 800 });
    const results = evaluateBundleChecks(recorded, ctrl.getPending(), [{ label: 'Rename in the other session', at: 3700 }]);
    expect(results.map((result) => [result.pass, result.actual])).toEqual([
      [true, 2000],
      [false, 2000],
      [true, 700],
    ]);
    expect(measureFromChecks(results)).toEqual({ measure: 'Rename in the other session', measureMs: 2000 });
  });

  it('checks text with a condition wait', async () => {
    const ownedPage = { id: 'page-1' };
    const ctrl = createCaseExpect({ ownsPage: (page) => page === ownedPage });
    let reads = 0;
    const makeLocator = (read: () => Promise<string | null>) =>
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- why: minimal structural Playwright Locator double for unit tests.
      ({
        textContent: read,
        page: () => ownedPage,
        evaluate: () => Promise.resolve(null),
        waitFor: () => Promise.resolve(),
      }) as unknown as Parameters<typeof ctrl.expect.text>[0];
    const locator = makeLocator(() => Promise.resolve(++reads > 2 ? 'Read 20 books' : 'Read books'));
    await ctrl.expect.text(locator, 'Read 20 books', { timeout: 1000, exact: true });
    await ctrl.expect.text(
      makeLocator(() => Promise.resolve('nope')),
      /20 books/,
      { timeout: 60 },
    );
    const [renamed, missing] = ctrl.getLiveResults();
    expect(renamed).toMatchObject({ kind: 'text', pass: true, actual: 'Read 20 books' });
    expect(missing).toMatchObject({ kind: 'text', pass: false, actual: 'nope' });
  });

  it('turns request checks into Network focus markers', () => {
    const ctrl = createCaseExpect();
    ctrl.expect.requests('GET */goals*', { from: 'Goals open in this tab' }).count(0);
    ctrl.expect.requests('GET */goals*').count({ max: 1 });
    expect(focusMarkersFromChecks(ctrl.getPending())).toEqual([
      { panel: 'network', match: 'GET */goals*', note: 'GET */goals* from "Goals open in this tab"' },
    ]);
  });
});

describe('verdict', () => {
  const ok: CheckResult = { kind: 'requests', label: 'a', pass: true, expected: '0', actual: 0 };
  const bad: CheckResult = { kind: 'timing', label: 'b', pass: false, expected: '<= 10 ms', actual: 20, detail: 'took 20 ms' };

  it('passes only when every check passed', () => {
    expect(computeVerdict([ok])).toEqual({ verdict: 'passed' });
    expect(computeVerdict([ok, bad])).toEqual({ verdict: 'failed', reason: 'b: took 20 ms' });
  });

  it('fails a case with no checks or an error', () => {
    expect(computeVerdict([]).verdict).toBe('failed');
    expect(computeVerdict([ok], 'page crashed')).toEqual({ verdict: 'failed', reason: 'page crashed' });
  });
});

describe('secret redaction', () => {
  const state = {
    cookies: [{ name: '__Host-session', value: 'cookie-secret-value-123', domain: 'focus.example.com' }],
    origins: [
      {
        origin: 'https://focus.example.com',
        localStorage: [
          { name: 'auth_token', value: 'local-token-abcdef' },
          { name: 'theme', value: 'dark-mode-preference' },
        ],
      },
    ],
  };

  it('collects cookie values and sensitive local storage values only', () => {
    const secrets = extractStateSecrets(state);
    expect(secrets).toContain('cookie-secret-value-123');
    expect(secrets).toContain('local-token-abcdef');
    expect(secrets).not.toContain('dark-mode-preference');
  });

  it('removes secrets, auth headers and passwords from text', () => {
    const secrets = extractStateSecrets(state);
    const text = redactOutputText(
      'failed with cookie-secret-value-123; Authorization: Bearer abc.def.ghi1234 password=hunter22 token local-token-abcdef',
      secrets,
    );
    expect(text).not.toMatch(/cookie-secret-value-123|abc\.def\.ghi1234|hunter22|local-token-abcdef/);
  });

  it('cleans every string in the run result', () => {
    const secrets = extractStateSecrets(state);
    const result: RunScriptResult = {
      success: false,
      title: 'Goals',
      sides: ['main'],
      output: '/out',
      warnings: ['saw cookie-secret-value-123'],
      cases: [
        {
          id: 'a',
          title: 'A',
          timing: false,
          verdict: 'failed',
          sides: [
            {
              side: 'main',
              origin: 'https://focus.example.com/?token=local-token-abcdef',
              verdict: 'failed',
              steps: 1,
              warnings: [],
              error: 'boom cookie-secret-value-123',
              checks: [{ kind: 'text', label: 'name', pass: false, expected: 'x', actual: 'local-token-abcdef' }],
            },
          ],
        },
      ],
    };
    const clean = JSON.stringify(sanitizeRunResult(result, secrets));
    expect(clean).not.toMatch(/cookie-secret-value-123|local-token-abcdef/);
    expect(clean).toContain('[redacted]');
  });
});

describe('waits', () => {
  it('until resolves on the first truthy value and times out with a message', async () => {
    let calls = 0;
    await expect(until(() => ++calls >= 3 && 'done', { interval: 1 })).resolves.toBe('done');
    await expect(until(() => false, { timeout: 20, interval: 5, message: 'goal row' })).rejects.toThrow(/goal row after 20 ms/);
  });

  it('warns on long waitForTimeout calls only', async () => {
    const warnings: string[] = [];
    const page = guardWaitForTimeout({ waitForTimeout: (_ms: number) => Promise.resolve() }, (warning) => warnings.push(warning));
    await page.waitForTimeout(200);
    await page.waitForTimeout(1500);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/waitForTimeout\(1500 ms\)/);
  });
});

describe('run arguments and sides', () => {
  it('parses sides, states, only and suite', () => {
    const options = parseRunArgs([
      'goals.rec.ts',
      '--side',
      'both',
      '--origin',
      'main=https://main.example.com',
      '--origin',
      'pr=https://pr.example.com',
      '--state',
      'a.json',
      '--state',
      'b=b.json',
      '--only',
      'live-rename',
      '--suite',
      'goals-live',
      '--json',
    ]);
    expect(options).toMatchObject({
      scriptPath: 'goals.rec.ts',
      sideSelection: ['main', 'pr'],
      origins: { main: 'https://main.example.com', pr: 'https://pr.example.com' },
      defaultState: 'a.json',
      sessionStates: { b: 'b.json' },
      only: ['live-rename'],
      suiteId: 'goals-live',
      json: true,
    });
  });

  it('resolves one side or both from the script sides', () => {
    const spec = validateRecordingSpec({
      title: 'x',
      sides: { main: 'https://main.example.com', pr: 'https://pr.example.com' },
      cases: [{ id: 'a', title: 'a', run }],
    });
    expect(resolveSideTargets(spec, { explicitSides: [], origins: {}, sideSelection: ['pr'] })).toEqual([
      { name: 'pr', origin: 'https://pr.example.com' },
    ]);
    expect(resolveSideTargets(spec, { explicitSides: [], origins: {} }).map((side) => side.name)).toEqual(['main', 'pr']);
    expect(() => resolveSideTargets(spec, { explicitSides: [], origins: {}, sideSelection: ['staging'] })).toThrow(/no origin/);
  });
});

const suite = (runs: Array<{ id: string; status: ReviewRunStatus; replayId?: string }>) => ({ id: 'goals', runs });

describe('suite run slots', () => {
  it('reuses a missing or running run, skips a passed one and retries a failed one in the same suite', () => {
    expect(resolveRunSlot(suite([]), 'a-main', { retry: false })).toMatchObject({ runId: 'a-main', skip: false });
    expect(resolveRunSlot(suite([{ id: 'a-main', status: 'running' }]), 'a-main', { retry: false })).toMatchObject({ runId: 'a-main' });
    expect(resolveRunSlot(suite([{ id: 'a-main', status: 'passed', replayId: 'r1' }]), 'a-main', { retry: false })).toMatchObject({
      skip: true,
      replayId: 'r1',
    });
    expect(
      resolveRunSlot(
        suite([
          { id: 'a-main', status: 'failed' },
          { id: 'a-main-2', status: 'failed' },
        ]),
        'a-main',
        { retry: true },
      ),
    ).toMatchObject({ runId: 'a-main-3', skip: false });
  });
});

describe('recorded network', () => {
  it('leaves out the requests a case setup made before recording started', () => {
    const har = {
      log: {
        entries: [
          { startedDateTime: '2026-12-27T10:00:00.000Z', request: { url: 'https://x/setup' } },
          { startedDateTime: '2026-12-27T10:00:02.000Z', request: { url: 'https://x/recorded' } },
        ],
      },
    };
    const kept = JSON.stringify(harSince(har, Date.parse('2026-12-27T10:00:01.000Z')));
    expect(kept).toContain('https://x/recorded');
    expect(kept).not.toContain('https://x/setup');
  });
});
