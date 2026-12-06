import { describe, expect, it } from 'vitest';

import type { FeedEntry } from '../src/client/index/Feed.tsx';
import { feedLayout } from '../src/client/index/feed-layout.ts';
import { miniTimeline } from '../src/client/index/mini-timeline.ts';
import { needsAttention, splitAttention } from '../src/client/index/needs-attention.ts';
import type { ReplaySummary } from '../src/shared/replay.ts';

const session = (id: string, capturedAt: string, errors = 0): FeedEntry => ({
  kind: 'session',
  id,
  summary: { id, capturedAt, consoleErrors: errors, failedRequests: 0 } as ReplaySummary,
});

const suite = (id: string, createdAt: string, status: 'Failed' | 'Complete'): FeedEntry =>
  ({
    kind: 'suite',
    id,
    suite: { id, title: id, createdAt, runDetails: [], people: [] },
    status,
    runs: [],
    hiddenRuns: 0,
    hosts: [],
  }) as never;

describe('needs attention', () => {
  it('counts replays with errors and failed suites', () => {
    expect(needsAttention(session('a', '2026-12-01T00:00:00Z', 2))).toBe(true);
    expect(needsAttention(session('b', '2026-12-01T00:00:00Z'))).toBe(false);
    expect(needsAttention(suite('s', '2026-12-01T00:00:00Z', 'Failed'))).toBe(true);
    expect(needsAttention(suite('t', '2026-12-01T00:00:00Z', 'Complete'))).toBe(false);
  });

  it('leads with the newest failures and keeps the rest in order', () => {
    const entries = [
      session('ok', '2026-12-05T10:00:00Z'),
      session('old', '2026-11-01T10:00:00Z', 1),
      suite('failed', '2026-12-04T10:00:00Z', 'Failed'),
      session('passed', '2026-12-03T10:00:00Z'),
    ];
    const { attention, rest } = splitAttention(entries);
    expect(attention.map((entry) => entry.id)).toEqual(['failed', 'old']);
    expect(rest.map((entry) => entry.id)).toEqual(['ok', 'passed']);
  });

  it('caps the lead', () => {
    const entries = Array.from({ length: 8 }, (_, index) => session(`e${index}`, `2026-12-0${index + 1}T00:00:00Z`, 1));
    expect(splitAttention(entries, 3).attention.map((entry) => entry.id)).toEqual(['e7', 'e6', 'e5']);
  });

  it('puts the attention group first when grouped by time only', () => {
    const entries = [session('ok', '2026-12-05T10:00:00Z'), session('bad', '2026-12-01T10:00:00Z', 3)];
    const grouped = feedLayout(entries, { grouped: true, columns: 1, calendar: 'utc' });
    expect(grouped.groups[0]).toMatchObject({ key: 'attention', label: 'Needs attention' });
    expect(grouped.groups.length).toBeGreaterThanOrEqual(2);
    const flat = feedLayout(entries, { grouped: false, columns: 1 });
    expect(flat.groups).toHaveLength(1);
  });
});

describe('mini timeline', () => {
  it('puts the error mark on the bar of the step where it happened', () => {
    const shape = miniTimeline({ steps: [0, 1000, 2000, 3000], errors: [{ at: 2500, count: 1 }] }, 4000, 120);
    expect(shape?.bars).toHaveLength(4);
    const third = shape?.bars[2];
    const mark = shape?.errors[0];
    expect(third && mark && mark.x >= third.left && mark.x <= third.left + third.width).toBe(true);
    expect(shape?.firstErrorStep).toBe(3);
    expect(shape?.steps).toBe(4);
  });

  it('draws nothing for an empty replay', () => {
    expect(miniTimeline({ steps: [], errors: [] }, 0)).toBeUndefined();
  });
});
