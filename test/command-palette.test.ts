import { describe, expect, it } from 'vitest';

import {
  filterPalette,
  paletteSections,
  providePaletteSections,
  setPaletteOpen,
  type PaletteSection,
} from '../src/client/palette/store.ts';

const run = () => {};
const sections: PaletteSection[] = [
  {
    title: 'Jump to',
    items: [
      { id: 's1', label: 'Type the email', time: '0:01.9', run },
      { id: 'r1', label: 'POST /api/session', detail: '404 Not Found', time: '0:07.2', run },
      { id: 'c1', label: 'Failed to load resource: 404', detail: 'error', time: '0:07.3', run },
    ],
  },
  { title: 'Actions', items: [{ id: 'a1', label: 'Copy link', run }] },
];

describe('filterPalette', () => {
  it('finds requests and console lines by status code', () => {
    const found = filterPalette(sections, '404');
    expect(found.map((section) => section.title)).toEqual(['Jump to']);
    expect(found[0]?.items.map((item) => item.id)).toEqual(['r1', 'c1']);
  });

  it('needs every word and drops empty sections', () => {
    expect(filterPalette(sections, 'post 404')[0]?.items.map((item) => item.id)).toEqual(['r1']);
    expect(filterPalette(sections, 'nothing here')).toEqual([]);
  });

  it('lists the first rows of each section for an empty query', () => {
    expect(filterPalette(sections, '', 2).map((section) => section.items.length)).toEqual([2, 1]);
  });
});

describe('providePaletteSections', () => {
  it('builds every owner in order when it opens and drops one on unmount', () => {
    providePaletteSections('suite', () => [{ title: 'Runs in this suite', items: [] }]);
    providePaletteSections('viewer', () => sections);
    setPaletteOpen(true);
    expect(paletteSections().map((section) => section.title)).toEqual(['Runs in this suite', 'Jump to', 'Actions']);
    setPaletteOpen(false);
    providePaletteSections('suite', undefined);
    setPaletteOpen(true);
    expect(paletteSections().map((section) => section.title)).toEqual(['Jump to', 'Actions']);
    setPaletteOpen(false);
    expect(paletteSections()).toEqual([]);
    providePaletteSections('viewer', undefined);
  });
});
