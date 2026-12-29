import { describe, expect, it } from 'vitest';

import { charsFor, columnNames } from '../src/client/viewer/overview/glance/column-names.ts';

describe('Overview column names', () => {
  it('keeps names that fit whole', () => {
    expect(columnNames(['main', 'PR 10782'], 40)).toEqual(['main', 'PR 10782']);
  });

  it('keeps the part that tells two long names apart when they share their start', () => {
    const [link, focus] = columnNames(['Dark mode, link readable in the tooltip', 'Dark mode, keyboard focus in the tooltip'], 20);
    expect(link).not.toBe(focus);
    expect(link).toContain('link');
    expect(focus).toContain('keyboard');
  });

  it('never cuts below a length that can still tell names apart, however narrow the column', () => {
    expect(charsFor(20)).toBeGreaterThanOrEqual(9);
  });

  it('shows more of a name in a wider column', () => {
    expect(charsFor(240)).toBeGreaterThan(charsFor(100));
  });
});
