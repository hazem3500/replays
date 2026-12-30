import type { Locator } from 'playwright-core';
import { describe, expect, it } from 'vitest';

import { createCaseExpect, evaluateBundleChecks, type CheckedBundle } from '../src/capture/script/checks.ts';
import { redactOutputText } from '../src/capture/script/redact.ts';
import { collectKnownSides, mergeCaseResults } from '../src/capture/script/runner.ts';
import { sideIdentity } from '../src/capture/script/side-runner.ts';
import type { CaseRunResult, RecordingSpec, SideRunResult } from '../src/capture/script/types.ts';

function asLocator(value: unknown): Locator {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- why: minimal test double for Playwright Locator.
  return value as Locator;
}

function makeLocator(page: unknown, readText: () => Promise<string | null>): Locator {
  return asLocator({
    textContent: readText,
    page: () => page,
    evaluate: () => Promise.resolve(null),
    waitFor: () => Promise.resolve(),
  });
}

function side(name: string, verdict: 'passed' | 'failed'): SideRunResult {
  return {
    side: name,
    origin: `https://${name}.example.com`,
    verdict,
    steps: 1,
    checks: [],
    warnings: [],
  };
}

describe('header redaction and request window checks', () => {
  it('redacts full Cookie, Set-Cookie and Authorization header lines through semicolons', () => {
    const headerText = [
      'Cookie: first=alpha123; second=beta456; third=gamma789',
      'Set-Cookie: sid=delta000; Path=/; HttpOnly',
      'Authorization: Bearer tok111; extra=secret222',
      'safe next line',
    ].join('\n');
    const clean = redactOutputText(headerText);
    expect(clean).not.toMatch(/alpha123|beta456|gamma789|delta000|tok111|secret222/);
    expect(clean).toContain('safe next line');
  });

  it('uses stepEnds when from === to, and fails inverted windows and --network off', () => {
    const recorded: CheckedBundle = {
      meta: { duration: 5000, captured: { network: 'headers' } },
      steps: [
        { label: 'Load', at: 1000 },
        { label: 'Rename', at: 3000 },
      ],
      network: [
        { method: 'GET', url: 'https://app.example.com/api/goals', at: 1500 },
        { method: 'GET', url: 'https://app.example.com/api/goals', at: 2500 },
      ],
    };
    const ctrl = createCaseExpect();
    ctrl.expect.requests('GET */goals', { from: 'Load', to: 'Load' }).count(1);
    ctrl.expect.requests('GET */goals', { from: 'Rename', to: 'Load' }).count(0);
    const [sameStep, inverted] = evaluateBundleChecks(recorded, ctrl.getPending(), [{ label: 'Load', at: 1800 }]);
    expect(sameStep).toMatchObject({ pass: true, actual: 1 });
    expect(inverted).toMatchObject({ pass: false, detail: 'step "Load" occurred before "Rename"' });

    const networkOff: CheckedBundle = { ...recorded, meta: { duration: 5000, captured: { network: 'off' } }, network: [] };
    const offCtrl = createCaseExpect();
    offCtrl.expect.requests('GET */goals').count(0);
    const [offResult] = evaluateBundleChecks(networkOff, offCtrl.getPending());
    expect(offResult).toMatchObject({ pass: false });
    expect(offResult?.detail).toMatch(/--network off/);
  });
});

describe('single-side re-runs and per-side result merging', () => {
  it('merges single-side re-runs per side, computes success from merged results, and keeps ${id}-${side} for multi-side suites', () => {
    const spec: Pick<RecordingSpec, 'cases' | 'sides'> = {
      sides: { main: 'https://main.example.com', pr: 'https://pr.example.com' },
      cases: [
        { id: 'a', title: 'A', run: () => Promise.resolve() },
        { id: 'b', title: 'B', run: () => Promise.resolve() },
      ],
    };
    const previous: CaseRunResult[] = [
      { id: 'a', title: 'A', timing: false, verdict: 'failed', sides: [side('main', 'passed'), side('pr', 'failed')] },
      { id: 'b', title: 'B', timing: false, verdict: 'failed', sides: [side('main', 'failed'), side('pr', 'passed')] },
    ];
    const updated: CaseRunResult[] = [{ id: 'a', title: 'A', timing: false, verdict: 'passed', sides: [side('pr', 'passed')] }];

    const merged = mergeCaseResults(previous, updated, spec, ['main', 'pr']);
    expect(merged[0]).toMatchObject({ id: 'a', verdict: 'passed' });
    expect(merged[0]?.sides.map((entry) => [entry.side, entry.verdict])).toEqual([
      ['main', 'passed'],
      ['pr', 'passed'],
    ]);
    expect(merged[1]).toMatchObject({ id: 'b', verdict: 'failed' });
    expect(merged.every((entry) => entry.verdict === 'passed')).toBe(false);

    const knownFromScript = collectKnownSides({ activeSides: [{ name: 'pr', origin: 'https://pr.example.com' }], spec, origins: {} });
    expect(sideIdentity({ id: 'a', title: 'A' }, { name: 'pr', origin: 'https://pr.example.com' }, knownFromScript.length <= 1)).toEqual({
      baseRunId: 'a-pr',
      runTitle: 'A (pr)',
    });
    const knownFromSuite = collectKnownSides({
      activeSides: [{ name: 'pr', origin: 'https://pr.example.com' }],
      spec: {},
      origins: {},
      suiteTargets: ['main'],
    });
    expect(sideIdentity({ id: 'a', title: 'A' }, { name: 'pr', origin: 'https://pr.example.com' }, knownFromSuite.length <= 1)).toEqual({
      baseRunId: 'a-pr',
      runTitle: 'A (pr)',
    });
  });
});

describe('locator ownership and barrier-adjusted timing', () => {
  it('rejects spoofed locators in expect.text and subtracts barrier wait from cross-step timing', async () => {
    const ownedPage = { id: 'owned' };
    const foreignPage = { id: 'foreign' };
    const ctrl = createCaseExpect({ ownsPage: (page) => page === ownedPage });

    await expect(ctrl.expect.text(asLocator({ textContent: () => Promise.resolve('fake') }), 'fake')).rejects.toThrow(/Playwright Locator/);
    await expect(
      ctrl.expect.text(
        makeLocator(foreignPage, () => Promise.resolve('fake')),
        'fake',
      ),
    ).rejects.toThrow(/owned by this case/);
    await ctrl.expect.text(
      makeLocator(ownedPage, () => Promise.resolve('real')),
      'real',
      { timeout: 0 },
    );
    expect(ctrl.getLiveResults()).toMatchObject([{ kind: 'text', pass: true, actual: 'real' }]);

    const recorded: CheckedBundle = {
      meta: { duration: 4000 },
      steps: [
        { label: 'Step A', at: 1000 },
        { label: 'Step B', at: 2500 },
        { label: 'Step C', at: 3200 },
      ],
      network: [],
    };
    const timingCtrl = createCaseExpect();
    timingCtrl.expect.timing('Step A', 'Step B', { max: 300 });
    timingCtrl.expect.timing('Step A', 'Step C', { max: 600 });
    const results = evaluateBundleChecks(recorded, timingCtrl.getPending(), [
      { label: 'Step A', startAt: 1000, at: 1200, endAt: 1200, barrierWaitMs: 500 },
      { label: 'Step B', startAt: 2500, at: 2800, endAt: 2800, barrierWaitMs: 1300 },
      { label: 'Step C', startAt: 3200, at: 3300, endAt: 3300, barrierWaitMs: 400 },
    ]);
    expect(results.map((entry) => [entry.pass, entry.actual])).toEqual([
      [true, 200],
      [true, 500],
    ]);
  });
});
