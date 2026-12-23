import { describe, expect, it } from 'vitest';

import {
  LABEL_CHAR_PX,
  besideName,
  charBudget,
  isIdSegment,
  labelFits,
  labelSegments,
  markWords,
  searchWords,
  shortenPath,
} from '../src/client/viewer/network/request-label.ts';

const UUID = '3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b';

describe('request label', () => {
  it('tells ids from names', () => {
    expect(['42', UUID, 'a1b2c3d4e5f60718', 'workspaces', 'v2', 'deadbeef'].map(isIdSegment)).toEqual([
      true,
      true,
      true,
      false,
      false,
      false,
    ]);
  });

  it('drops the query and the hash, keeps a short id, and swaps a long id for :id', () => {
    expect(labelSegments(`/api/organizations/${UUID}/projects/7?include=members#top`)).toEqual([
      'api',
      'organizations',
      ':id',
      'projects',
      '7',
    ]);
    expect(shortenPath('/api/projects/7?x=1')).toBe('/api/projects/7');
    expect(shortenPath('/api/projects/1234567')).toBe('/api/projects/:id');
  });

  it('leaves a short path unchanged', () => {
    expect(shortenPath('/api/me', 40)).toBe('/api/me');
    expect(shortenPath('/', 4)).toBe('/');
    expect(shortenPath('/api/workspaces/12/search', 40)).toBe('/api/workspaces/12/search');
  });

  it('fills the budget with as many trailing segments as fit', () => {
    expect(shortenPath(`/api/organizations/${UUID}/workspaces/12/search`, 30)).toBe('/api/…/workspaces/12/search');
    expect(shortenPath('/api/organizations/workspaces/projects/search', 36)).toBe('/api/…/workspaces/projects/search');
    expect(shortenPath('/api/organizations/workspaces/projects/search', 28)).toBe('/api/…/projects/search');
  });

  it('falls back to the last segment, then never cuts below the tightest form', () => {
    expect(shortenPath('/api/organizations/workspaces/search', 18)).toBe('/api/…/search');
    expect(shortenPath('/api/organizations/workspaces/search', 5)).toBe('/api/…/search');
  });

  it('cuts nothing without a budget, and measures a budget from a width', () => {
    expect(shortenPath('/api/a/b/c/d/e/f/g/h/i/j/k')).toBe('/api/a/b/c/d/e/f/g/h/i/j/k');
    expect(charBudget(0, 7)).toBeUndefined();
    expect(charBudget(140, 7)).toBe(20);
    expect(charBudget(20, 7)).toBe(8);
    expect(labelFits('/api/workspaces/12/current', 0)).toBe(true);
    expect(labelFits('/api/workspaces/12/current', 80)).toBe(false);
    expect(labelFits('/api/workspaces/12/current', 400)).toBe(true);
  });

  it('keeps the segment a search matches when it shortens', () => {
    const words = searchWords('  Organizations ');
    expect(words).toEqual(['organizations']);
    expect(shortenPath('/api/organizations/workspaces/search', 18)).toBe('/api/…/search');
    expect(shortenPath('/api/organizations/workspaces/search', 18, words)).toBe('/api/organizations/…/search');
    expect(shortenPath('/api/a/b/c/d/e/f/g/h/i/j/k', 12, ['e'])).toBe('/api/…/e/…/k');
    // why: a word that only spans a slash marks no segment, so the label shortens as before.
    expect(shortenPath('/api/organizations/workspaces/search', 18, ['s/w'])).toBe('/api/…/search');
  });

  it('marks every search word in a label, ignoring case', () => {
    expect(markWords('api.Example.com', ['example'])).toEqual([
      { text: 'api.', hit: false },
      { text: 'Example', hit: true },
      { text: '.com', hit: false },
    ]);
    expect(markWords('plain', [])).toEqual([{ text: 'plain', hit: false }]);
  });
});

describe('besideName', () => {
  const name = { path: '/api/cart', query: '?coupon=SPRING10', host: 'cdn.example.test' };

  it('shows the host once the path and host fit together, and leaves the path the rest of the width', () => {
    expect(besideName(name, [], 400)).toEqual({ query: '', host: 'cdn.example.test', pathWidth: 400 - 17 * LABEL_CHAR_PX });
    expect(besideName(name, [], 120)).toEqual({ query: '', host: '', pathWidth: 120 });
  });

  it('shows the query and the host on a search match even when the row is narrow', () => {
    expect(besideName(name, ['spring'], 120).query).toBe('?coupon=SPRING10');
    expect(besideName(name, ['cdn'], 120).host).toBe('cdn.example.test');
  });

  it('keeps the whole width for the path on a panel that leaves hosts out of its rows, even on a host match', () => {
    expect(besideName(name, ['cdn'], 250, false)).toEqual({ query: '', host: '', pathWidth: 250 });
  });

  it('takes no more than the two fifths a long host can fill from the path', () => {
    const long = { path: '/api/cart', host: 'static-assets.eu-central.cdn.example.test' };
    expect(besideName(long, ['cdn'], 300).pathWidth).toBeCloseTo(180);
  });

  it('shows nothing beside the path before the row is measured', () => {
    expect(besideName(name, [], 0)).toEqual({ query: '', host: '', pathWidth: 0 });
  });
});
