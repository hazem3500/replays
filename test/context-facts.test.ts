import { describe, expect, it } from 'vitest';

import type { ReplayContext } from '../src/shared/context.ts';
import type { ReplayBundle } from '../src/shared/replay.ts';
import { contextFacts, differingKeys } from '../src/client/viewer/overview/context-facts.ts';
import { currentTab } from '../src/shared/views.ts';

const context = (app: NonNullable<ReplayContext['app']>, test?: ReplayContext['test']): ReplayContext => ({
  version: 1,
  capturedAt: '2026-10-10T12:00:00.000Z',
  app,
  ...(test ? { test } : {}),
});

const meta = { id: 'r', url: 'https://shop.test/cart?token=x#top', viewport: { width: 1280, height: 720 } } as ReplayBundle['meta'];
const of = (value: ReplayContext | undefined) => ({ meta, ...(value ? { context: value } : {}) });
const facts = (app: NonNullable<ReplayContext['app']>) => contextFacts(of(context(app)));
const keyed = (value: ReplayContext | undefined) => Object.fromEntries(contextFacts(of(value)).map((fact) => [fact.key, fact.value]));

describe('contextFacts', () => {
  it('still gives the page and viewport for a recording without context', () => {
    expect(keyed(undefined)).toEqual({ url: 'shop.test/cart', viewport: '1280\u00d7720' });
  });

  it('never carries the query string or fragment of the page', () => {
    expect(JSON.stringify(contextFacts(of(undefined)))).not.toMatch(/token|top/);
  });

  it('reads browser, user, org and flags from the context fields', () => {
    const fields = {
      browsers: ['chromium'],
      uploadedBy: 'ana@x.test',
      organization: 'Acme',
      featureFlags: { newCheckout: true, darkMode: false },
    };
    expect(keyed({ ...context({ name: 'Shop' }), fields })).toMatchObject({
      browser: 'chromium',
      user: 'ana@x.test',
      org: 'Acme',
      flags: 'newCheckout',
    });
  });

  it('names the pull request a recording belongs to, from its sources', () => {
    const sources = [{ provider: 'github', ref: 'o/r#42', url: 'https://github.com/o/r/pull/42' }];
    expect(keyed({ ...context({ name: 'Shop' }), sources }).change).toBe('#42');
  });

  it('falls back to a branch field when there is no pull request', () => {
    expect(keyed({ ...context({ name: 'Shop' }), fields: { branch: 'main' } }).change).toBe('main');
  });

  it('lists app, build and test values in reading order and shortens the commit', () => {
    const listed = contextFacts(
      of(
        context(
          { name: 'Shop', environment: 'staging', version: '1.2.3', commit: 'abcdef0123456789', origin: 'https://other.test' },
          { suite: 'Checkout', case: 'coupon' },
        ),
      ),
    );
    expect(listed.map((fact) => [fact.key, fact.value])).toEqual([
      ['url', 'shop.test/cart'],
      ['viewport', '1280\u00d7720'],
      ['app', 'Shop'],
      ['environment', 'staging'],
      ['version', '1.2.3'],
      ['commit', 'abcdef0'],
      ['origin', 'https://other.test'],
      ['suite', 'Checkout'],
      ['case', 'coupon'],
    ]);
  });
});

describe('differingKeys', () => {
  it('marks nothing when alone', () => {
    expect(differingKeys(facts({ name: 'Shop' }), [])).toEqual(new Set());
  });

  it('marks a value that differs from the other recording', () => {
    const own = facts({ name: 'Shop', version: '2.0.0' });
    expect(differingKeys(own, [facts({ name: 'Shop', version: '1.0.0' })])).toEqual(new Set(['version']));
  });

  it('marks nothing beside a recording with no context at all', () => {
    expect(differingKeys(facts({ name: 'Shop', version: '2.0.0' }), [[]])).toEqual(new Set());
  });

  it('marks a fact the other recording lacks', () => {
    expect(differingKeys(facts({ name: 'Shop', version: '2.0.0' }), [facts({ name: 'Shop' })])).toEqual(new Set(['version']));
  });
});

describe('currentTab', () => {
  it('sends the retired context tab to the overview and leaves other tabs alone', () => {
    expect([currentTab('context'), currentTab('network')]).toEqual(['overview', 'network']);
  });
});
