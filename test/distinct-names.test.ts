import { describe, expect, it } from 'vitest';

import { distinctNames } from '../src/client/compare/distinct-names.ts';

describe('distinctNames', () => {
  it('drops the leading words every name shares', () => {
    expect(distinctNames(['Apply coupon SPRING10 (passed)', 'Apply coupon SPRING10 (failed)'])).toEqual(['(passed)', '(failed)']);
  });

  it('keeps names that share nothing', () => {
    expect(distinctNames(['Checkout', 'Sign in'])).toEqual(['Checkout', 'Sign in']);
  });

  it('keeps full names when one name is only the shared words', () => {
    expect(distinctNames(['Checkout', 'Checkout retry'])).toEqual(['Checkout', 'Checkout retry']);
  });

  it('trims a separator left at the start', () => {
    expect(distinctNames(['Checkout · Chrome', 'Checkout · Safari'])).toEqual(['Chrome', 'Safari']);
  });

  it('leaves a single name alone', () => {
    expect(distinctNames(['Checkout'])).toEqual(['Checkout']);
  });
});
