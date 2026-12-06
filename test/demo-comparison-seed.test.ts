import { describe, expect, it } from 'vitest';

import { createComparisonSeed } from '../scripts/demo-comparison-seed.mjs';
import { assertReplayBundle } from '../src/shared/replay.ts';

describe('demo comparison seed', () => {
  const { replays, suites } = createComparisonSeed();
  const byId = new Map(replays.map((replay) => [replay.meta.id, replay]));
  const lcp = (id: string | undefined) =>
    byId.get(id ?? '')?.performance?.entries.find((entry) => entry.kind === 'largest-contentful-paint')?.value ?? Number.NaN;

  it('ships the suites the viewer comparison is demonstrated with', () => {
    expect(suites.map((suite) => [suite.id, suite.runs.length])).toEqual([
      ['demo-compare-performance', 2],
      ['demo-compare-design', 2],
      ['demo-compare-browsers', 4],
      ['demo-compare-coupon', 2],
      ['demo-compare-nightly', 6],
    ]);
  });

  it('gives every run its own recording, titled after that run', () => {
    for (const suite of suites)
      for (const run of suite.runs) expect(byId.get(run.replayId ?? '')?.meta.title).toBe(`${suite.title} · ${run.label}`);
  });

  it('writes valid, distinct, fictional bundles', () => {
    expect(byId.size).toBe(replays.length);
    for (const replay of replays) {
      expect(() => assertReplayBundle(replay)).not.toThrow();
      expect(replay.context?.fields?.fictional).toBe(true);
    }
  });

  it('makes the performance suite’s Before slower than its After', () => {
    const [before, after] = suites[0]?.runs ?? [];
    expect(lcp(before?.replayId)).toBeGreaterThan(lcp(after?.replayId));
  });

  it('pairs a failing and a passing run of the same coupon test', () => {
    const coupon = suites.find((suite) => suite.id === 'demo-compare-coupon');
    expect(coupon?.runs.map((run) => run.status)).toEqual(['failed', 'passed']);
    const [failed, passed] = (coupon?.runs ?? []).map((run) => byId.get(run.replayId ?? ''));
    const status = (replay: typeof failed) => replay?.network.find((entry) => entry.id === 'checkout-coupon')?.status;
    expect(status(failed)).toBe(422);
    expect(status(passed)).toBe(200);
    expect(JSON.stringify(passed?.events)).toContain('SPRING10 applied');
    expect(JSON.stringify(passed?.events)).not.toContain('has expired');
  });
});
