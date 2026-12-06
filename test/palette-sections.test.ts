import { describe, expect, it, vi } from 'vitest';

import type { ReplaySummary } from '../src/shared/replay.ts';
import type { ReviewSuiteIndexRun } from '../src/shared/review-suite.ts';
import { compareSection } from '../src/client/compare/palette-compare.ts';
import { paletteSections, providePaletteSections, refreshPalette, setPaletteOpen } from '../src/client/palette/store.ts';
import { suiteRunsSection } from '../src/client/suite/palette-runs.ts';
import { errorText } from '../src/client/viewer/palette-items.ts';

const summary = (id: string, title: string, capturedAt: string, errors = 0): ReplaySummary => ({
  id,
  title,
  url: 'https://shop.test/checkout',
  host: 'shop.test',
  capturedAt,
  duration: 12_000,
  steps: 4,
  consoleErrors: errors,
  failedRequests: 0,
  source: 'agent',
});

const run = (sequence: number, label: string, status: ReviewSuiteIndexRun['status'], replayId?: string): ReviewSuiteIndexRun => ({
  id: `run-${sequence}`,
  sequence,
  label,
  status,
  startedAt: '2026-11-03T10:00:00Z',
  ...(replayId ? { replayId } : {}),
});

const noop = () => undefined;

describe('compare with in the palette', () => {
  const base = summary('base', 'Checkout coupon', '2026-11-03', 1);

  it('lists the last passing run of the same test first, then likely matches, then the full picker', () => {
    const section = compareSection({
      base,
      replays: [base, summary('older-fail', 'Checkout coupon', '2026-11-01', 2), summary('pass', 'Checkout coupon', '2026-11-02')],
      exclude: ['base'],
      pick: noop,
      choose: noop,
    });
    expect(section.title).toBe('Compare with…');
    expect(section.items.map((item) => [item.id, item.detail])).toEqual([
      ['compare-pass', 'Last passing run'],
      ['compare-older-fail', 'Likely match'],
      ['compare-choose', undefined],
    ]);
  });

  it('still offers the full picker before the recordings list has loaded', () => {
    const choose = vi.fn<(id?: string) => void>();
    const section = compareSection({ base, replays: undefined, exclude: ['base'], pick: noop, choose });
    section.items[0]?.run();
    expect(section.items.map((item) => item.label)).toEqual(['Choose a recording to compare']);
    expect(choose).toHaveBeenCalledOnce();
  });
});

describe('runs in this suite in the palette', () => {
  it('lists runs with a recording, leaves out the one on screen and opens the picked run', () => {
    const open = vi.fn<(id?: string) => void>();
    const section = suiteRunsSection(
      [run(1, 'Checkout desktop', 'passed', 'a'), run(2, 'Checkout phone', 'failed', 'b'), run(3, 'Not uploaded', 'running')],
      false,
      'a',
      open,
    );
    expect(section.items.map((item) => [item.label, item.detail])).toEqual([['Checkout phone', 'Failed']]);
    section.items[0]?.run();
    expect(open).toHaveBeenCalledWith('b');
  });
});

describe('palette error rows', () => {
  it('say failed once, with the status in the detail', () => {
    expect(errorText({ kind: 'network', label: 'GET 127.0.0.1/api/coupons failed (404 Not Found)' })).toEqual({
      label: 'GET 127.0.0.1/api/coupons',
      detail: 'Failed, 404 Not Found',
    });
    expect(errorText({ kind: 'console', label: 'Console error: boom' })).toEqual({ label: 'boom', detail: 'Console error' });
  });
});

describe('refreshPalette', () => {
  it('rebuilds the open palette with rows that arrived after it opened', () => {
    let rows = 0;
    providePaletteSections('late', () => (rows ? [{ title: 'Late', items: [{ id: 'x', label: 'X', run: () => {} }] }] : []));
    setPaletteOpen(true);
    expect(paletteSections()).toHaveLength(0);
    rows = 1;
    refreshPalette();
    expect(paletteSections().map((section) => section.title)).toEqual(['Late']);
    setPaletteOpen(false);
    providePaletteSections('late', undefined);
  });
});
