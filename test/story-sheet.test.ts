import { describe, expect, it } from 'vitest';

import { pickDetent } from '../src/client/hooks/use-story-sheet.ts';

const sizes = { peek: 132, half: 400, full: 736 };

describe('pickDetent', () => {
  it('settles a slow release on the nearest detent', () => {
    expect(pickDetent(sizes, 150, 0)).toBe('peek');
    expect(pickDetent(sizes, 420, 0)).toBe('half');
    expect(pickDetent(sizes, 700, 0)).toBe('full');
  });

  it('moves a flick at least one detent in its direction', () => {
    expect(pickDetent(sizes, 410, 0.5)).toBe('full');
    expect(pickDetent(sizes, 390, -0.5)).toBe('peek');
  });

  it('projects a fast release past the next detent', () => {
    expect(pickDetent(sizes, 200, 3)).toBe('full');
  });

  it('never steps past the last detent', () => {
    expect(pickDetent(sizes, 736, 1)).toBe('full');
    expect(pickDetent(sizes, 132, -1)).toBe('peek');
  });
});
