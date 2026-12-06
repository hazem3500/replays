import { describe, expect, it } from 'vitest';

import { divergenceText, earliestDivergence, firstDivergence, normalise } from '../src/client/compare/diverge.ts';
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
    expect(divergenceText(found ?? { at: 0, index: 0, focus: undefined, other: undefined }, { focus: 'Before', other: 'After' })).toEqual({
      lead: 'Differs at 0:00.8',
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
      lead: 'Different paths',
      detail: 'These runs part from the first step.',
    });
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
