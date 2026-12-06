import { describe, expect, it } from 'vitest';

import {
  alignedSteps,
  differences,
  divergenceText,
  earliestDivergence,
  firstDivergence,
  isOnlyDifference,
  nextDifference,
  normalise,
} from '../src/client/compare/diverge.ts';
import type { ReplayNetworkEntry, ReplayStep } from '../src/shared/replay.ts';

const step = (at: number, label: string, kind = 'click'): ReplayStep => ({ at, kind, label });
const request = (at: number, url: string, status: number, method = 'POST'): ReplayNetworkEntry => ({
  id: `r${at}`,
  at,
  duration: 50,
  method,
  url,
  status,
  statusText: '',
  requestHeaders: [],
  responseHeaders: [],
});
const run = (steps: ReplayStep[], network: ReplayNetworkEntry[] = []) => ({ steps, network });

describe('normalise', () => {
  it('takes out ids, numbers and quoted values', () => {
    expect(normalise('Typed "ada@example.com" into Email')).toBe('typed "" into email');
    expect(normalise('/v1/orders/3f2c1a9e-1b2c-4d5e-8f90-1234567890ab/items')).toBe('/v#/orders/:id/items');
    expect(normalise('/v1/coupons/SPRING10')).toBe('/v#/coupons/:id');
    expect(normalise('Waited 1,250 ms for 3 rows')).toBe('waited # ms for # rows');
    expect(normalise('Opened ord_8f2k91x')).toBe('opened :id');
  });

  it('keeps plain words apart', () => {
    expect(normalise('Clicked Checkout')).not.toBe(normalise('Clicked Cancel'));
  });
});

describe('firstDivergence', () => {
  it('reads two runs that differ only in values as the same', () => {
    const before = run(
      [step(100, 'Typed "ada@a.test" into Email'), step(900, 'Clicked Pay')],
      [request(950, 'https://a.test/v1/orders/41', 201)],
    );
    const after = run(
      [step(120, "Typed 'bo@b.test' into Email"), step(980, 'Clicked Pay')],
      [request(1010, 'https://b.test/v1/orders/97', 201)],
    );
    expect(firstDivergence(before, after)).toBeUndefined();
  });

  it('finds the first request whose answer changed, on the focused clock', () => {
    const before = run([step(100, 'Clicked Apply')], [request(150, '/v1/cart', 200, 'GET'), request(5700, '/v1/coupons/SPRING10', 200)]);
    const after = run([step(100, 'Clicked Apply')], [request(160, '/v1/cart', 200, 'GET'), request(5900, '/v1/coupons/SUMMER24', 422)]);
    const found = firstDivergence(before, after);
    expect(found).toEqual({
      at: 5700,
      index: 1,
      focus: { at: 5700, text: 'POST /v1/coupons/SPRING10 answered 200' },
      other: { at: 5900, text: 'POST /v1/coupons/SUMMER24 answered 422' },
    });
  });

  it('takes the earlier of a step and a request mismatch', () => {
    const before = run([step(100, 'Clicked Pay'), step(2000, 'Saw the receipt')], [request(3000, '/v1/orders', 201)]);
    const after = run([step(100, 'Clicked Pay'), step(2100, 'Saw an error')], [request(2900, '/v1/orders', 500)]);
    expect(firstDivergence(before, after)?.focus?.text).toBe('Saw the receipt');
  });

  it('names a run that stopped early', () => {
    const found = firstDivergence(run([step(100, 'Clicked Pay'), step(800, 'Saw the receipt')]), run([step(100, 'Clicked Pay')]));
    expect(found).toEqual({ at: 800, index: 1, focus: { at: 800, text: 'Saw the receipt' }, other: undefined });
    expect(
      divergenceText(found ?? { at: 0, index: 0, focus: undefined, other: undefined }, { focus: 'Before', other: 'After' }, [
        step(100, 'Clicked Pay'),
        step(800, 'Saw the receipt'),
      ]),
    ).toEqual({
      lead: 'Runs split at step 2, Saw the receipt',
      detail: 'Before: Saw the receipt. After had ended.',
    });
  });

  it('skips folded steps', () => {
    const folded: ReplayStep = { ...step(150, 'Navigated to /cart', 'navigate'), folded: true };
    expect(firstDivergence(run([step(100, 'Clicked Cart'), folded]), run([step(100, 'Clicked Cart')]))).toBeUndefined();
  });
});

describe('divergenceText', () => {
  it('says when two runs part at once', () => {
    const found = firstDivergence(run([step(0, 'Opened the shop')]), run([]));
    expect(divergenceText(found ?? { at: 0, index: 0, focus: undefined, other: undefined }, { focus: 'Shop', other: 'Signup' })).toEqual({
      lead: 'These are different tests',
      detail: 'They part from the first step, so there is no split to show.',
    });
  });

  it('names the split after the step at that number, skipping folded steps', () => {
    const folded: ReplayStep = { ...step(150, 'Navigated to /cart', 'navigate'), folded: true };
    const steps = [step(100, 'Opened the cart'), folded, step(200, 'Applied the coupon')];
    const found = { at: 200, index: 1, focus: { at: 210, text: 'POST /v1/coupons answered 200' }, other: undefined };
    expect(divergenceText(found, { focus: 'Before', other: 'After' }, steps).lead).toBe('Runs split at step 2, Applied the coupon');
  });
});

describe('earliestDivergence', () => {
  it('picks the recording that parts first', () => {
    const focus = { name: 'A', bundle: run([step(100, 'One'), step(200, 'Two'), step(300, 'Three')]) };
    const late = { name: 'B', bundle: run([step(100, 'One'), step(200, 'Two'), step(300, 'Other')]) };
    const early = { name: 'C', bundle: run([step(100, 'One'), step(200, 'Else')]) };
    expect(earliestDivergence(focus, [late, early])?.other.name).toBe('C');
    expect(earliestDivergence(focus, [{ name: 'D', bundle: focus.bundle }])).toBeUndefined();
  });
});

describe('differences', () => {
  it('lists every mismatch and walks them with wrap', () => {
    const focus = run([step(100, 'One'), step(200, 'Two'), step(300, 'Three')], [request(250, '/v1/a', 200)]);
    const other = run([step(100, 'One'), step(200, 'Else'), step(300, 'Three')], [request(260, '/v1/a', 500)]);
    const times = differences(focus, other);
    expect(times).toEqual([200, 250]);
    expect(nextDifference(times, 0)).toBe(200);
    expect(nextDifference(times, 200)).toBe(250);
    expect(nextDifference(times, 250)).toBe(200);
    expect(differences(focus, focus)).toEqual([]);
    expect(nextDifference([], 0)).toBeUndefined();
  });

  it('knows when the difference in view is the only one', () => {
    expect(isOnlyDifference([200], 205)).toBe(true);
    expect(isOnlyDifference([200], 400)).toBe(false);
    expect(isOnlyDifference([200, 250], 200)).toBe(false);
    expect(isOnlyDifference([], 0)).toBe(false);
  });

  it('aligns both runs step by step around the split', () => {
    const rows = alignedSteps(run([step(100, 'One'), step(200, 'Two')]), run([step(100, 'One'), step(200, 'Else'), step(300, 'More')]), 1);
    expect(rows.map((row) => row.state)).toEqual(['same', 'split', 'after']);
    expect(rows[2]).toMatchObject({ focus: undefined, other: 'More' });
  });
});

const replay = (id: string, capturedAt: string, errors: number, title = 'Checkout flow') => ({
  id,
  title,
  url: 'https://shop.test/cart',
  capturedAt,
  consoleErrors: errors,
  failedRequests: 0,
});

describe('lastPassing', () => {
  it('suggests the newest similar recording without errors', async () => {
    const { lastPassing } = await import('../src/client/compare/candidates.ts');
    const base = { id: 'f', title: 'Checkout flow', url: 'https://shop.test/cart', capturedAt: '2026-12-05T00:00:00Z' };
    const found = lastPassing(base, [
      replay('old-pass', '2026-12-01T00:00:00Z', 0),
      replay('new-fail', '2026-12-04T00:00:00Z', 2),
      replay('new-pass', '2026-12-03T00:00:00Z', 0),
      replay('other', '2026-12-04T12:00:00Z', 0, 'Unrelated signup'),
    ]);
    expect(found?.id).toBe('new-pass');
  });
});
