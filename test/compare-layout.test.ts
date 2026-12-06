import { describe, expect, it } from 'vitest';

import { bestGrid, CAPTION_ROW, gridRects, placementsFor, spotlightRects } from '../src/client/compare/layout.ts';
import { fillViewport } from '../src/client/timeline.ts';

describe('compare layout', () => {
  it('picks the grid that gives each tile the most area', () => {
    expect(bestGrid(2, { width: 1200, height: 600 }, 16 / 10)).toMatchObject({ columns: 2, rows: 1 });
    expect(bestGrid(4, { width: 1200, height: 750 }, 16 / 10)).toMatchObject({ columns: 2, rows: 2 });
    expect(bestGrid(9, { width: 1200, height: 750 }, 16 / 10)).toMatchObject({ columns: 3, rows: 3 });
    expect(bestGrid(3, { width: 400, height: 900 }, 16 / 10)).toMatchObject({ columns: 1, rows: 3 });
  });

  it('fills the stage with equal cells and centres a short last row', () => {
    const rects = gridRects(5, { width: 1200, height: 700 }, 1.6);
    const [first, , third, fourth, last] = rects;
    expect(first).toMatchObject({ x: 0, y: 0 });
    expect((third?.x ?? 0) + (third?.width ?? 0)).toBeCloseTo(1200);
    expect((last?.y ?? 0) + (last?.height ?? 0)).toBeCloseTo(700);
    const lastRowWidth = (last?.x ?? 0) + (last?.width ?? 0) - (fourth?.x ?? 0);
    expect(fourth?.x).toBeCloseTo((1200 - lastRowWidth) / 2);
  });

  it('narrows cells on a wide, short stage so each recording fills its width with no side bars', () => {
    const viewport = { width: 1280, height: 800 };
    const rects = gridRects(4, { width: 1160, height: 409 }, viewport.width / viewport.height);
    const [first, second] = rects;
    if (!first || !second) throw new Error('Expected a row of two cells');
    expect(first.width).toBeLessThan((1160 - 8) / 2);
    expect(second.x - (first.x + first.width)).toBeCloseTo(8);
    expect(first.x).toBeCloseTo(1160 - (second.x + second.width));
    expect(fillViewport({ width: first.width, height: first.height - CAPTION_ROW }, viewport).x).toBe(0);
  });

  it('puts the spotlight strip beside a wide stage and under a tall one', () => {
    const [a, b, hero, c] = spotlightRects(4, 2, { width: 1400, height: 700 }, 1.6);
    expect(hero?.role).toBe('spotlight');
    for (const strip of [a, b, c]) expect(strip?.x).toBeGreaterThan(hero?.x ?? Infinity);
    const [top, ...rest] = spotlightRects(4, 0, { width: 600, height: 900 }, 1.6);
    for (const strip of rest) expect(strip.y).toBeGreaterThan((top?.y ?? 0) + (top?.height ?? Infinity));
  });

  it('gives the focused tile the whole stage in single and hides the others where the grid has them', () => {
    const box = { width: 1000, height: 600 };
    const single = placementsFor({ layout: 'single', count: 3, focus: 1, box, aspect: 1.6 });
    const grid = placementsFor({ layout: 'grid', count: 3, focus: 1, box, aspect: 1.6 });
    expect(single[1]).toEqual({ x: 0, y: 0, width: 1000, height: 600, role: 'single' });
    expect(single[0]).toEqual({ ...grid[0], role: 'hidden' });
    expect(single[2]?.role).toBe('hidden');
  });

  it('spotlights the focused tile', () => {
    const placements = placementsFor({ layout: 'spotlight', count: 3, focus: 2, box: { width: 1400, height: 700 }, aspect: 1.6 });
    expect(placements.map((item) => item.role)).toEqual(['strip', 'strip', 'spotlight']);
  });

  it('places nothing before the stage is measured', () => {
    expect(placementsFor({ layout: 'grid', count: 2, focus: 0, box: { width: 0, height: 0 }, aspect: 1.6 })).toEqual([]);
  });
});
