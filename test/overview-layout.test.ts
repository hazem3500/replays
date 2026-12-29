import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { resolveLayout } from '../src/client/viewer/overview/layout/defaults.ts';
import { bucketed, goodTone, seriesPoints, valueAt, type LayoutData } from '../src/client/viewer/overview/layout/series.ts';
import { assertOverviewLayout } from '../src/shared/overview-layout.ts';

const data: LayoutData = {
  steps: [
    { at: 0, kind: 'navigate', label: 'Opens the shop' },
    { at: 2000, kind: 'click', label: 'Applies the coupon' },
  ],
  requests: [
    { at: 500, method: 'GET', url: 'https://shop.test/api/cart?x=1', failed: false, status: 200 },
    { at: 2100, method: 'GET', url: 'https://shop.test/api/coupons/SPRING10', failed: true, status: 404 },
  ],
  console: [{ at: 2110, level: 'error', message: 'Coupon lookup failed' }],
};

describe('overview layout series', () => {
  it('counts what the playhead has reached', () => {
    const failed = seriesPoints({ series: 'network.failed' }, data);
    expect(valueAt(failed, undefined, 2000)).toBe(0);
    expect(valueAt(failed, undefined, 2100)).toBe(1);
    expect(bucketed(seriesPoints({ series: 'network.requests' }, data), undefined, 3000, 3)).toEqual([1, 0, 1]);
  });

  it('reports a series the recorder never measured instead of drawing zeros', () => {
    const fps = seriesPoints({ series: 'perf.fps', agg: 'latest' }, data);
    expect(fps.captured).toBe(false);
    expect(valueAt(fps, 'latest', 2000)).toBeUndefined();
    expect(bucketed(fps, 'latest', 3000, 3)).toEqual([]);
  });

  it('tones a zero-is-good number', () => {
    expect(goodTone('zero', 0)).toBe('good');
    expect(goodTone('zero', 2)).toBe('danger');
    expect(goodTone(undefined, 2)).toBeUndefined();
  });
});

describe('overview layout defaults', () => {
  it('fills every empty slot from the session and shows paths only', () => {
    const resolved = resolveLayout({ version: 2, layout: 'review', slots: {} }, data, 3000);
    expect(resolved.verdict.result).toBe('fail');
    expect(resolved.failure).toMatchObject({ what: 'GET /api/coupons/SPRING10', at: 2100, tab: 'network' });
    expect(resolved.changes.metrics.map((metric) => metric.label)).toEqual(['Failed requests', 'Console errors']);
    expect(resolved.lookHere).toHaveLength(3);
    expect(resolved.lookHere[0]).toMatchObject({ tab: 'network', filter: 'failed', at: 2100 });
    expect(Object.values(resolved.sources).every((source) => source === 'default')).toBe(true);
  });

  it('names a console error as the first failure when it comes before any failed request', () => {
    const early = { ...data, console: [{ at: 900, level: 'error' as const, message: 'Cart is empty' }] };
    const resolved = resolveLayout({ version: 2, layout: 'review', slots: {} }, early, 3000);
    expect(resolved.failure).toEqual({ what: 'Cart is empty', at: 900, tab: 'console' });
  });

  it('names the earliest failure even when the recording lists rows out of time order', () => {
    const shuffled = {
      ...data,
      requests: [
        { ...data.requests[1]!, at: 3000 },
        { ...data.requests[1]!, at: 2500, url: 'https://shop.test/api/late' },
      ],
      console: [
        { at: 5000, level: 'error' as const, message: 'Late error' },
        { at: 1000, level: 'error' as const, message: 'Early error' },
      ],
    };
    const layout = { version: 2 as const, layout: 'review' as const, slots: {} };
    expect(resolveLayout(layout, shuffled, 6000).failure).toEqual({ what: 'Early error', at: 1000, tab: 'console' });
    const noConsole = { ...shuffled, console: [] };
    expect(resolveLayout(layout, noConsole, 6000).failure).toMatchObject({ what: 'GET /api/late', at: 2500 });
  });

  it('names no first failure for a clean recording', () => {
    const clean = { ...data, requests: data.requests.slice(0, 1), console: [] };
    expect(resolveLayout({ version: 2, layout: 'review', slots: {} }, clean, 3000).failure).toBeUndefined();
  });

  it('keeps notes people added beside the default moments', () => {
    const note = { id: 'n1', title: 'Look here', at: 1000, by: 'human' as const };
    const resolved = resolveLayout({ version: 2, layout: 'story', slots: { timeline: { id: 'timeline', moments: [note] } } }, data, 3000);
    expect(resolved.timeline.moments.map((moment) => moment.id)).toContain('n1');
    expect(resolved.timeline.moments.length).toBeGreaterThan(1);
  });

  it('accepts the sample review spec', () => {
    const sample: unknown = JSON.parse(readFileSync(new URL('../sample/overview-layout-review.json', import.meta.url), 'utf8'));
    expect(() => assertOverviewLayout(sample)).not.toThrow();
  });
});

describe('overview defaults for a recording whose only failure is a missing favicon', () => {
  const favicon = { at: 100, method: 'GET', url: 'https://shop.test/favicon.ico', failed: true, status: 404 };
  const cart = { at: 500, method: 'GET', url: 'https://shop.test/api/cart', failed: false, status: 200 };
  const coupon = { at: 2100, method: 'GET', url: 'https://shop.test/api/coupons/SPRING10', failed: true, status: 404 };
  const quiet: LayoutData = { ...data, requests: [cart, favicon], console: [] };
  const resolved = resolveLayout({ version: 2, layout: 'review', slots: {} }, quiet, 3000);

  it('passes, with no failure to link to', () => {
    expect(resolved.verdict.result).toBe('pass');
    expect(resolved.failure).toBeUndefined();
  });

  it('has no failure among the places to look or the moments', () => {
    expect(resolved.lookHere.map((card) => card.id)).not.toContain('look-failed');
    expect(resolved.timeline.moments.filter((moment) => moment.tone === 'danger')).toEqual([]);
  });

  it('counts nothing, because nothing relevant failed', () => {
    expect(resolved.changes.metrics).toEqual([]);
    expect(seriesPoints({ series: 'network.failed' }, quiet)).toMatchObject({ times: [] });
  });

  it('still reports a favicon that failed some other way than not being found', () => {
    const refused = { ...quiet, requests: [{ ...favicon, status: 500 }] };
    expect(resolveLayout({ version: 2, layout: 'review', slots: {} }, refused, 3000).verdict.result).toBe('fail');
  });

  it('keeps a real failure that happened beside the favicon', () => {
    const both = { ...data, requests: [favicon, coupon], console: [] };
    const mixed = resolveLayout({ version: 2, layout: 'review', slots: {} }, both, 3000);
    expect(mixed.failure).toMatchObject({ what: 'GET /api/coupons/SPRING10' });
    expect(mixed.changes.metrics.map((metric) => metric.label)).toEqual(['Failed requests']);
    expect(seriesPoints({ series: 'network.failed' }, both)).toMatchObject({ times: [2100] });
  });
});
