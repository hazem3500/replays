import { describe, expect, it } from 'vitest';

import { errorHeadline } from '../src/client/index/first-error.ts';

describe('errorHeadline', () => {
  it('leads a failed request with its status and drops the origin', () => {
    expect(errorHeadline({ kind: 'request', message: 'GET https://shop.test/api/coupons/SPRING10 404' })).toBe(
      '404 · GET /api/coupons/SPRING10',
    );
  });

  it('keeps the query and a network error name', () => {
    expect(errorHeadline({ kind: 'request', message: 'POST https://shop.test/api/pay?retry=1 net::ERR_FAILED' })).toBe(
      'net::ERR_FAILED · POST /api/pay?retry=1',
    );
  });

  it('leaves console messages and unparsed requests as logged', () => {
    expect(errorHeadline({ kind: 'console', message: 'TypeError: x is undefined' })).toBe('TypeError: x is undefined');
    expect(errorHeadline({ kind: 'request', message: 'GET /relative 500' })).toBe('500 · GET /relative');
  });
});
