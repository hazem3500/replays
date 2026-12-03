import { describe, expect, it } from 'vitest';

import { contextInput, mergeContextInput } from '../src/server/context-merge.ts';
import type { ReplayContext } from '../src/shared/context.ts';

const current: ReplayContext = {
  version: 1,
  capturedAt: '2026-10-06T00:00:00.000Z',
  app: { name: 'Focus', environment: 'staging' },
  fields: { suite: 'smoke', shard: 2 },
  sources: [
    { provider: 'github', ref: 'acme/web#12', url: 'https://github.com/acme/web/issues/12' },
    { provider: 'url', url: 'https://ci.example.com/run/1', label: 'CI run' },
  ],
};

describe('context merge', () => {
  it('drops the version so the result reads like a context file', () => {
    expect(contextInput(current)).not.toHaveProperty('version');
    expect(contextInput(undefined)).toEqual({});
  });

  it('merges objects key by key and removes keys set to null', () => {
    const next = mergeContextInput(current, { app: { environment: null, version: '2' }, fields: { shard: null } });
    expect(next.app).toEqual({ name: 'Focus', version: '2' });
    expect(next.fields).toEqual({ suite: 'smoke' });
    expect(next.capturedAt).toBe(current.capturedAt);
  });

  it('drops an object that the patch empties, and a part set to null', () => {
    const next = mergeContextInput(current, { fields: { suite: null, shard: null }, app: null });
    expect(next).not.toHaveProperty('fields');
    expect(next).not.toHaveProperty('app');
  });

  it('adds sources and replaces the one with the same provider and ref or url', () => {
    const next = mergeContextInput(current, {
      sources: [
        { provider: 'url', url: 'https://ci.example.com/run/1', label: 'CI run (retry)' },
        { provider: 'github', ref: 'acme/web#13' },
      ],
    });
    expect(next.sources).toEqual([
      current.sources?.[0],
      { provider: 'url', url: 'https://ci.example.com/run/1', label: 'CI run (retry)' },
      { provider: 'github', ref: 'acme/web#13' },
    ]);
  });

  it('starts from nothing when there is no context', () => {
    expect(mergeContextInput(undefined, { test: { case: 'checkout' } })).toEqual({ test: { case: 'checkout' } });
  });

  it('refuses a patch that is not an object or has unknown keys', () => {
    expect(() => mergeContextInput(current, [])).toThrow('must be a JSON object');
    expect(() => mergeContextInput(current, { version: 2 })).toThrow('unsupported keys: version');
  });
});
